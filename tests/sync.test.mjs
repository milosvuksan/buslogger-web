import assert from "node:assert/strict";
import test from "node:test";

const memory = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) },
});

const { journalStore, mergeCollections, classifyEntries, vehicleHistory, decodeJournalImport } = await import("../app/lib/store.ts");
const analytics = await import("../app/lib/analytics.ts");
const { describeConflict } = await import("../app/lib/conflicts.ts");

const entry = (id, garage, date = "2026-10-01", extra = {}) => ({ id, garageNumber: garage, lineNumber: "", lineTitle: "", busModel: "", busSize: "", dateOfSighting: date, ...extra });

test("edits are queued like the app and deletes carry the synced revision", () => {
  const ns = "account:test-1";
  journalStore.replaceJournals(ns, [{ id: "j1", name: "Main", entries: [entry("e1", "1001")] }], true);
  assert.deepEqual(journalStore.pendingMutations(ns).map((m) => `${m.entityType}:${m.operation}:${m.baseRevision}`), ["journal:upsert:0", "entry:upsert:0"]);

  journalStore.markProcessed(ns, journalStore.pendingMutations(ns).map((m) => m.mutationId));
  journalStore.applyChanges(ns, [
    { cursor: 1, entityType: "journal", entityId: "j1", action: "upsert", revision: 1, payload: { id: "j1", name: "Main" } },
    { cursor: 2, entityType: "entry", entityId: "e1", action: "upsert", revision: 3, payload: { id: "e1", journalId: "j1", garageNumber: "1001", dateOfSighting: "2026-10-01" } },
  ]);
  journalStore.replaceJournals(ns, [{ id: "j1", name: "Main", entries: [] }], true);
  const [deletion] = journalStore.pendingMutations(ns);
  assert.equal(deletion.operation, "delete");
  assert.equal(deletion.baseRevision, 3);
  assert.equal(journalStore.loadJournals(ns)[0].entries.length, 0);
});

test("acknowledging a batch preserves and rebases edits made during a snapshot in a single write", () => {
  const ns = "account:test-2";
  journalStore.replaceJournals(ns, [{ id: "j", name: "A", entries: [entry("e", "900")] }], true);
  const sent = journalStore.pendingMutations(ns);
  journalStore.replaceJournals(ns, [{ id: "j", name: "B", entries: [entry("e", "901"), entry("new", "902")] }], true);
  journalStore.saveSettings(ns, { defaultJournalId: "j", lineOptions: [], busModels: ["Hess"] }, true);
  const before = journalStore.getVersion();
  journalStore.commitSyncPage(ns, sent, {
    cursor: 12, hasMore: false, fullResync: true,
    changes: sent.map((m) => ({ ...m, action: "upsert", revision: 7, cursor: 12 })),
    results: [{ revision: 7 }, { duplicate: true, revision: 7 }],
  });
  assert.equal(journalStore.getVersion(), before + 1);
  assert.equal(journalStore.loadJournals(ns)[0].name, "B");
  // Both entries are untimed. The new one should still be first after a rebase.
  assert.deepEqual(journalStore.loadJournals(ns)[0].entries.map((e) => e.garageNumber), ["902", "901"]);
  assert.deepEqual(journalStore.loadSettings(ns).busModels, ["Hess"]);
  assert.equal(journalStore.entryRevision(ns, "e"), 7);
  assert.equal(journalStore.pendingCount(ns), 4);
  assert.equal(journalStore.pendingMutations(ns).find((m) => m.entityId === "e").baseRevision, 7);
});

test("malformed snapshots and missing acknowledgements never reset the local cache or drop edits", () => {
  const ns = "account:bad-reply";
  const journals = [{ id: "j", name: "Main", entries: [entry("e", "111")] }];
  journalStore.replaceJournals(ns, journals, true);
  const sent = journalStore.pendingMutations(ns);
  const reply = { cursor: 9, fullResync: true, hasMore: false, changes: [] };
  for (const results of [undefined, [], [{ revision: 1 }], [{ revision: 1 }, {}]]) {
    assert.throws(() => journalStore.commitSyncPage(ns, sent, { ...reply, results }), /Incomplete sync/);
  }
  assert.throws(() => journalStore.commitSyncPage(ns, sent, {
    ...reply, results: [{ revision: 1 }, { revision: 1 }],
    changes: [{ entityType: "entry", entityId: "e", revision: 1, payload: { journalId: "j", boardingStation: {} } }],
  }), /Invalid station/);
  assert.deepEqual(journalStore.loadJournals(ns), journals);
  assert.deepEqual(journalStore.pendingMutations(ns), sent);
  assert.equal(journalStore.cursor(ns), 0);
});

test("storage failures warn users and never erase the guest log during a merge", () => {
  const ns = "account:quota", guest = "guest-quota";
  const journals = [{ id: "j", name: "Main", entries: [entry("e", "111")] }];
  journalStore.replaceJournals(guest, journals, false);
  const write = localStorage.setItem;
  try {
    localStorage.setItem = () => { throw new Error("Quota exceeded"); };
    assert.throws(() => journalStore.mergeNamespace(guest, ns), /Free up browser storage/);
    assert.equal(journalStore.hasData(ns), false);
    assert.deepEqual(journalStore.loadJournals(guest), journals);
    journalStore.replaceJournals(ns, journals, true);
    assert.match(journalStore.storageWarning(ns), /storage is full/);
  } finally { localStorage.setItem = write; }
  journalStore.replaceJournals(ns, journals, true);
  assert.equal(journalStore.storageWarning(ns), null);
});

test("a resolved conflict event removes it everywhere", () => {
  const ns = "account:test-3";
  const conflict = { id: "c1", entityType: "entry", entityId: "e", localPayload: { garageNumber: "1", deletedAt: "x" }, cloudPayload: { garageNumber: "1" }, status: "pending" };
  journalStore.applyChanges(ns, [{ cursor: 1, entityType: "conflict", entityId: "c1", action: "conflict", revision: 0, payload: conflict }]);
  assert.equal(journalStore.conflicts(ns).length, 1);
  journalStore.applyChanges(ns, [{ cursor: 2, entityType: "conflict", entityId: "c1", action: "conflict", revision: 0, payload: { ...conflict, status: "resolved_local" } }]);
  assert.equal(journalStore.conflicts(ns).length, 0);
});

test("deletion conflicts are described as deletions", () => {
  const view = describeConflict({ id: "c", entityType: "entry", entityId: "e", baseRevision: 1, sourceDeviceId: "", status: "pending",
    localPayload: { garageNumber: "1234", deletedAt: "2026-10-01" }, cloudPayload: { garageNumber: "1234", lineNumber: "7A" } });
  assert.equal(view.title, "Ride · bus 1234");
  assert.ok(view.localDeleted);
  assert.equal(view.cloudSummary, "line 7A");
});

test("signed-out rides merge into the account without reviving deleted rides", () => {
  const merged = mergeCollections(
    [{ id: "a", name: "Main", entries: [entry("1", "700")] }],
    [{ id: "b", name: " main ", entries: [entry("2", "701"), entry("gone", "702")] }],
    new Set(), new Set(["gone"]),
  );
  assert.deepEqual(merged.map((j) => j.entries.map((e) => e.id)), [["1", "2"]]);
});

test("analytics match the app", () => {
  const entries = [entry("1", "1100", "2026-10-01", { lineNumber: "7A", busSize: "Single" }), entry("2", "1100", "2026-10-02", { lineNumber: "7A" }), entry("3", "750", "2026-10-03")];
  const summary = analytics.buildInsightsSummary(entries);
  assert.equal(summary.uniqueBuses, 2);
  assert.equal(summary.repeatRatePercent, 33);
  assert.equal(summary.currentStreak, 3);
  assert.equal(summary.topModelLabel, "Hess");
  assert.deepEqual(analytics.groupEntries(entries, "GARAGE_ASC").map((g) => g.garageNumber), ["750", "1100"]);
  assert.equal(analytics.countNewBuses(entries, 30, "2026-10-05"), 2);
  assert.equal(analytics.logoForGarage("812"), "/logos/volvo.png");
});

test("bulk review changes only selected unclassified entries and imports keep explicit types", () => {
  const legacy = entry("x", "800");
  const original = { id: "main", name: "Main", entries: [
    legacy, { ...legacy, id: "y", entryKind: "unknown" }, { ...legacy, id: "z", entryKind: "sighting" }, { ...legacy, id: "w" },
  ] };
  const reviewed = classifyEntries(original, new Set(["x", "y", "z"]), "ride");
  assert.deepEqual(reviewed.entries.map((e) => e.entryKind), ["ride", "ride", "sighting", undefined]);
  assert.equal(original.entries[0].entryKind, undefined);
  assert.deepEqual(decodeJournalImport(JSON.stringify(reviewed), []), reviewed);
  assert.throws(() => decodeJournalImport(JSON.stringify({ ...original, entries: [{ ...legacy, entryKind: "invalid" }] }), []));
  const ns = "account:bulk";
  journalStore.replaceJournals(ns, [original], false);
  journalStore.replaceJournals(ns, [reviewed], true);
  assert.deepEqual(journalStore.pendingMutations(ns).map((m) => [m.entityId, m.payload.entryKind]), [["x", "ride"], ["y", "ride"]]);
});

test("autofill selects each latest known vehicle field independently of collection order", () => {
  const history = [
    entry("1", "700", "2026-05-31", { busSize: "Double", busModel: "Old" }),
    entry("2", "700", "2026-06-01", { busSize: "Single", timeOfSighting: "09:40:00" }),
    entry("3", "700", "2026-06-01", { busModel: "Volvo", timeOfSighting: "16:40:00" }),
    entry("4", "700", "2026-06-02", { busSize: "  " }),
    entry("5", "701", "2026-06-03", { busModel: "Solaris", busSize: "Double" }),
  ];
  for (const rows of [history, [...history].reverse()]) assert.deepEqual(vehicleHistory(rows, "700"), { busModel: "Volvo", busSize: "Single", lineNumber: "", lineTitle: "" });
  assert.deepEqual(vehicleHistory(history, "780"), { busModel: "", busSize: "", lineNumber: "", lineTitle: "" });
});

test("travel stats use known local hours, handle ties and keep same-name stops separate", () => {
  const first = { stationId: "a", nameSnapshot: "Centar" };
  const second = { ...first, stationId: "b" };
  const base = entry("1", "1000", "2024-02-29", { entryKind: "ride", timeOfSighting: "00:00:00", boardingStation: first, exitStation: first });
  const stats = analytics.buildJourneyStats([
    base,
    { ...base, id: "2", exitStation: second, timeOfSighting: "23:59" },
    { ...base, id: "3", boardingStation: null, exitStation: null, timeOfSighting: "", exitTime: "05:23" },
    { ...base, id: "4", entryKind: "sighting" },
    { ...base, id: "5", entryKind: undefined },
    { ...base, id: "6", entryKind: "unknown" },
  ]);
  assert.deepEqual([stats.rides, stats.sightings, stats.unknown], [3, 1, 2]);
  assert.deepEqual([stats.knownTimes, stats.boardings, stats.exits, stats.both], [2, 2, 2, 2]);
  assert.deepEqual(stats.peakHours, [0, 23]);
  assert.equal(stats.weekdays[3][0], 1);
  assert.equal(stats.hours[5], 0);
  assert.deepEqual(stats.stations.map((s) => [s.id, s.rides, s.boarding, s.exit]), [["a", 2, 2, 1], ["b", 1, 0, 1]]);
  assert.deepEqual(analytics.buildJourneyStats([]).peakHours, []);
});

test("a tab rereads another tab's committed journal while holding the write lock", async () => {
  const ns = "account:tabs";
  journalStore.replaceJournals(ns, [{ id: "one", name: "One", entries: [] }], true);
  const other = (await import("../app/lib/store.ts?other-tab")).journalStore;
  assert.equal(other.loadJournals(ns).length, 1);
  const add = (store, id) => store.exclusive(ns, () => store.replaceJournals(ns, [...store.loadJournals(ns), { id, name: id, entries: [] }], true));
  await Promise.all([add(journalStore, "two"), add(other, "three")]);
  await journalStore.exclusive(ns, () => {
    assert.equal(journalStore.loadJournals(ns).length, 3);
    assert.deepEqual(journalStore.pendingMutations(ns).map((m) => m.entityId).sort(), ["one", "three", "two"]);
  });
});

test("guest Belgrade presets survive sign-in without changing existing cities, defaults or log detail", () => {
  const ns = "account:guest-presets";
  const prefs = {enabled:["novi_sad"],defaults:{novi_sad:"j"},logDetail:"minimum",models:["Higer"],lines:[{number:"860S",title:"Branch"}]};
  const guest = {enabled:["belgrade"],logDetail:"detailed",models:["higer","Guest","guest"],lines:[
    {title:"Branch",number:"860s"},{number:"860Š",title:"Branch"}
  ]};
  const settings = p => ({defaultJournalId:null, busModels:[],lineOptions:[],networkPreferences:JSON.stringify(p)});
  journalStore.saveSettings(ns,settings(prefs),false);
  for (let i=0; i<2; i++) {
    journalStore.saveSettings("guest",settings(guest),false);
    journalStore.mergeNamespace("guest",ns);
  }
  const merged = journalStore.loadSettings(ns).networkPreferences;
  assert.deepEqual(JSON.parse(merged),{...prefs,models:["Higer","Guest"],lines:[prefs.lines[0],guest.lines[1]]});
  assert.equal(journalStore.loadSettings("guest"),null);
  assert.deepEqual(journalStore.pendingMutations(ns).map(m=>m.payload.networkPreferences),[merged]);
});

test("untimed suggestions use the newest same-day log even when its id sorts earlier", () => {
  const ns = "account:untimed";
  const old = entry("z_old","700",undefined,{lineNumber:"4",lineTitle:"Old",busModel:"Old",busSize:"Single"});
  const recent = entry("a_new","700",undefined,{lineNumber:"9",lineTitle:"New",busModel:"New",busSize:"Double"});
  for (const entries of [[old], [old,recent]]) journalStore.replaceJournals(ns,[{id:"j",name:"Daily",entries}],false);
  const rows = journalStore.loadJournals(ns)[0].entries;
  assert.deepEqual(vehicleHistory(rows,"700"),{busModel:"New",busSize:"Double",lineNumber:"9",lineTitle:"New"});
});

test("previous line stays paired with its title and independent of the last model", () => {
  const rows = [entry("a","700","2026-01-01",{lineNumber:"4",lineTitle:"Old"}),entry("b","700","2026-01-02",{lineNumber:"5",lineTitle:"Centre"}),entry("c","700","2026-01-03",{busModel:"Neobus"})];
  assert.deepEqual(vehicleHistory(rows,"700"),{busModel:"Neobus",busSize:"",lineNumber:"5",lineTitle:"Centre"});
});
