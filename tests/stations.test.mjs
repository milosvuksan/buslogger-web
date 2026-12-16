import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { journalStore, decodeJournalImport, normalizeStationSelection, normalizeRideTime, rideFields } from "../app/lib/store.ts";
import * as transit from "../app/lib/transit.ts";
import { describeConflict } from "../app/lib/conflicts.ts";

const memory = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) } });
const ride = { id: "e", garageNumber: "1234", lineNumber: "7A", lineTitle: "Saved line", busModel: "", busSize: "Single", dateOfSighting: "2020-01-01" };
const board = { stationId: "fixture:1", nameSnapshot: "Železnička stanica", catalogVersion: "v1", routeVariantId: "fixture:v", sequence: 0 };
const exit = { ...board, sequence: 2 };
const journal = (entry) => [{ id: "j", name: "Trips", entries: [entry] }];
const change = (entry, revision = 4) => ({ cursor: revision, entityType: "entry", entityId: entry.id, action: "upsert", revision, payload: { ...entry, journalId: "j" } });
const clearQueue = (ns) => journalStore.markProcessed(ns, journalStore.pendingMutations(ns).map((m) => m.mutationId));

test("legacy browser rows and queued payloads keep omissions, IDs and revisions", () => {
  const ns = "account:legacy-upgrade";
  const mutation = { mutationId: "old", entityType: "entry", entityId: "e", operation: "upsert", baseRevision: 7, payload: { ...ride, journalId: "j" } };
  memory.set(`buslogger:data:${ns}`, JSON.stringify({ journals: { j: { id: "j", name: "Trips", revision: 3, deletedAt: null } }, entries: { e: { ...ride, journalId: "j", revision: 7, deletedAt: null } }, pending: [{ ...mutation, createdAt: 123 }] }));
  assert.deepEqual(journalStore.loadJournals(ns), journal(ride));
  journalStore.replaceJournals(ns, journalStore.loadJournals(ns), true);
  assert.deepEqual(journalStore.pendingMutations(ns), [mutation]);
  assert.equal("boardingStation" in mutation.payload, false);
  assert.equal("timeOfSighting" in mutation.payload, false);
});

test("station/time-only edits, clears, cloud changes and tombstones round-trip", () => {
  const ns = "account:station-edits";
  journalStore.replaceJournals(ns, journal(ride), true); clearQueue(ns);
  journalStore.replaceJournals(ns, journal({ ...ride, boardingStation: board, exitStation: null, timeOfSighting: "23:55", exitTime: "00:15" }), true);
  const [mutation] = journalStore.pendingMutations(ns);
  assert.equal(journalStore.pendingCount(ns), 1);
  assert.deepEqual(mutation.payload.boardingStation, normalizeStationSelection(board));
  assert.equal(mutation.payload.exitStation, null);
  assert.equal(mutation.payload.timeOfSighting, "23:55:00"); assert.equal(mutation.payload.exitTime, "00:15:00");
  clearQueue(ns);
  journalStore.applyChanges(ns, [change({ ...ride, boardingStation: board, exitStation: exit })]);
  const loaded = journalStore.loadJournals(ns)[0].entries[0];
  assert.equal(loaded.exitStation.sequence, 2); assert.equal(loaded.boardingStation.directionId, null);
  journalStore.replaceJournals(ns, journal(loaded), true); assert.equal(journalStore.pendingCount(ns), 0);
  journalStore.replaceJournals(ns, journal({ ...loaded, boardingStation: null }), true);
  assert.equal(journalStore.pendingMutations(ns)[0].payload.boardingStation, null);
  assert.equal(journalStore.pendingMutations(ns)[0].payload.exitStation.sequence, 2);
  clearQueue(ns);
  journalStore.replaceJournals(ns, [{ id: "j", name: "Trips", entries: [] }], true);
  const deletion = journalStore.pendingMutations(ns)[0];
  assert.equal(deletion.operation, "delete"); assert.equal(deletion.baseRevision, 4);
  assert.equal(deletion.payload.exitStation.nameSnapshot, exit.nameSnapshot);
});

test("editing an open ride uses its original revision after a remote endpoint change", () => {
  const ns = "account:open-editor";
  journalStore.replaceJournals(ns, journal(ride), false);
  journalStore.applyChanges(ns, [change({ ...ride, boardingStation: board }, 4)]);
  const opened = journalStore.loadJournals(ns)[0].entries[0];
  const revision = journalStore.entryRevision(ns, opened.id);
  journalStore.applyChanges(ns, [change({ ...ride, boardingStation: { ...board, sequence: 3 } }, 5)]);
  journalStore.replaceJournals(ns, journal({ ...opened, exitStation: exit }), true, { [opened.id]: revision });
  assert.equal(journalStore.pendingMutations(ns)[0].baseRevision, 4);
});

test("imports, exports, rekeying and guest merges retain station snapshots", () => {
  const legacy = decodeJournalImport(JSON.stringify({ id: "j", name: "Old", entries: [ride] }), []);
  assert.equal(legacy.entries[0].boardingStation, undefined);
  for (const fields of [{}, { boardingStation: board }, { exitStation: exit }, { boardingStation: board, exitStation: exit }]) {
    const imported = decodeJournalImport(JSON.stringify({ id: "j", name: "Trips", entries: [{ ...ride, ...fields }] }), journal(ride));
    assert.notEqual(imported.id, "j"); assert.notEqual(imported.entries[0].id, "e");
    assert.deepEqual(rideFields(imported.entries[0]), rideFields(fields));
    assert.deepEqual(decodeJournalImport(JSON.stringify(imported), []), imported);
  }
  journalStore.replaceJournals("station-guest", journal({ ...ride, boardingStation: board }), false);
  journalStore.mergeNamespace("station-guest", "account:station-merge");
  assert.equal(journalStore.loadJournals("account:station-merge")[0].entries[0].boardingStation.nameSnapshot, board.nameSnapshot);
  assert.equal(journalStore.hasData("station-guest"), false);
});

test("a malformed ride fails the whole import instead of silently dropping rows", () => {
  for (const invalid of [null, { ...ride, garageNumber: " ", lineNumber: "" }, { ...ride, busModel: 123 }]) {
    assert.throws(() => decodeJournalImport(JSON.stringify({ name: "Trips", entries: [ride, invalid] }), []), /position 2/);
  }
});

test("invalid selections fail before replacing usable local data", () => {
  assert.equal(normalizeRideTime(""), ""); assert.equal(normalizeRideTime("08:15"), "08:15:00");
  for (const time of ["24:00", "12:60:00", "08:00:60"]) assert.equal(normalizeRideTime(time), null);
  for (const s of [{}, { ...board, stationId: " " }, { ...board, nameSnapshot: "x".repeat(301) }, { ...board, sequence: -1 }, { ...board, catalogVersion: null }, { ...board, routeVariantId: null }, { ...board, sequence: null }]) assert.throws(() => normalizeStationSelection(s));
  const ns = "account:invalid-station";
  journalStore.replaceJournals(ns, journal({ ...ride, boardingStation: board }), false);
  assert.throws(() => journalStore.applyChanges(ns, [change({ ...ride, boardingStation: {} })]));
  assert.equal(journalStore.loadJournals(ns)[0].entries[0].boardingStation.nameSnapshot, board.nameSnapshot);
});

const catalog = { schemaVersion: 1, version: "v1", stations: [
  { id: "fixture:1", name: "Železnička stanica", searchText: "zeleznicka stanica", identityPrecision: "provider_stop", stopCode: "42" },
  { id: "fixture:2", name: "Železnička stanica", searchText: "zeleznicka stanica", identityPrecision: "provider_stop" },
], routes: [{ id: "r", name: "Loop", displayNumber: "7A", variantIds: ["v"] }], routeVariants: [{ id: "v", routeId: "r", directionId: null, stops: [{ stationId: "fixture:1", sequence: 0 }, { stationId: "fixture:2", sequence: 1 }, { stationId: "fixture:1", sequence: 2 }] }] };

test("accent/Cyrillic/code search keeps opposite stops and loop occurrences distinct", () => {
  transit.validateCatalog(catalog);
  assert.equal(transit.stationSearchText("Железничка станица"), "zeleznicka stanica");
  assert.equal(transit.stationSearchText("Ђорђа"), "djordja");
  assert.equal(transit.stationChoices(catalog, "ЖЕЛЕЗНИЧКА").length, 2);
  assert.equal(transit.stationChoices(catalog, "42").length, 1);
  const choices = transit.stationChoices(catalog, "Železnička", "v");
  assert.deepEqual(choices.map((c) => c.selection.sequence), [0, 1, 2]);
  assert.ok(choices.every((c) => c.selection.directionId === null && c.selection.catalogVersion === "v1"));
  assert.throws(() => transit.validateCatalog({ ...catalog, stations: catalog.stations.slice(1) }));
  assert.equal(transit.stationSummary({}), "");
});

test("failed catalog refresh retains the cache; a new catalog never rewrites rides", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json(catalog); await transit.refreshCatalog();
    globalThis.fetch = async () => Response.json({ schemaVersion: 99 }); await assert.rejects(transit.refreshCatalog());
    assert.equal(transit.cachedCatalog().version, "v1");
    globalThis.fetch = async () => Response.json({ ...catalog, version: "v2", stations: [catalog.stations[1]], routeVariants: [], routes: [] });
    await transit.refreshCatalog(); assert.equal(transit.cachedCatalog().version, "v2");
    assert.equal(journalStore.loadJournals("account:station-merge")[0].entries[0].boardingStation.nameSnapshot, board.nameSnapshot);
  } finally { globalThis.fetch = original; }
});

test("conflicts describe endpoint clears and repeated occurrences", () => {
  const view = describeConflict({ id: "c", entityType: "entry", entityId: "e", baseRevision: 1, sourceDeviceId: "", status: "pending", localPayload: { boardingStation: null, exitStation: exit, exitTime: "08:40:00" }, cloudPayload: { boardingStation: board, exitStation: { ...exit, sequence: 5 }, exitTime: "08:50:00" } });
  assert.match(view.localSummary, /boarded at unknown/); assert.match(view.localSummary, /stop 3/);
  assert.match(view.cloudSummary, /stop 6/); assert.match(view.cloudSummary, /08:50:00/);
});

// Compile API parameter properties and reuse the real store singleton for cloud tests.
const compile = (s) => ts.transpileModule(s, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const asModule = (s) => `data:text/javascript;base64,${Buffer.from(s).toString("base64")}`;
const apiModule = asModule(compile(await readFile(new URL("../app/lib/api.ts", import.meta.url), "utf8")));
const cloudSource = compile(await readFile(new URL("../app/lib/cloud.ts", import.meta.url), "utf8"))
  .replace('"./api"', JSON.stringify(apiModule)).replace('"./store"', JSON.stringify(new URL("../app/lib/store.ts", import.meta.url).href));
const { cloud } = await import(asModule(cloudSource));

test("old servers cannot acknowledge and drop queued station selections", async () => {
  const original = globalThis.fetch, ns = "account:old-server";
  journalStore.replaceJournals(ns, journal({ ...ride, boardingStation: board }), true);
  const before = journalStore.pendingMutations(ns); let writes = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) return Response.json({ token: "fixture", record: { id: "old-server", email: "fixture@example.com", verified: true } });
    if (JSON.parse(init.body).mutations.length) writes++;
    return Response.json({ cursor: 0, hasMore: false, fullResync: false, changes: [], results: [] });
  };
  try {
    await assert.rejects(cloud.signIn("fixture@example.com", "test-only"), /server needs the station journal update/);
    assert.equal(writes, 0); assert.deepEqual(journalStore.pendingMutations(ns), before);
    assert.equal(journalStore.loadJournals(ns)[0].entries[0].boardingStation.nameSnapshot, board.nameSnapshot);
  } finally { cloud.signOut(); globalThis.fetch = original; }
});

test("station-aware sync rebases later endpoint clears", async () => {
  const original = globalThis.fetch, ns = "account:new-server";
  journalStore.replaceJournals(ns, journal({ ...ride, boardingStation: board, exitStation: exit }), true);
  journalStore.replaceJournals(ns, journal({ ...ride, boardingStation: null, exitStation: exit }), true);
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) return Response.json({ token: "fixture", record: { id: "new-server", email: "fixture@example.com", verified: true } });
    const request = JSON.parse(init.body); sent.push(...request.mutations);
    return Response.json({ supportsStationSelections: true, cursor: sent.length, hasMore: false, fullResync: false,
      results: request.mutations.map((m) => ({ revision: m.baseRevision + 1 })),
      changes: request.mutations.map((m) => ({ cursor: sent.length, entityType: m.entityType, entityId: m.entityId, revision: m.baseRevision + 1, action: "upsert", payload: m.payload })),
    });
  };
  try {
    await cloud.signIn("fixture@example.com", "test-only"); assert.equal(journalStore.pendingCount(ns), 0);
    const edits = sent.filter((m) => m.entityType === "entry");
    assert.equal(edits.length, 2); assert.equal(edits[1].baseRevision, 1); assert.equal(edits[1].payload.boardingStation, null);
    assert.equal(journalStore.loadJournals(ns)[0].entries[0].exitStation.sequence, 2);
  } finally { cloud.signOut(); globalThis.fetch = original; }
});

test("late sync replies cannot restore private data, move guest rides or continue with a different account's token", async () => {
  const original = globalThis.fetch;
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const requests = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) {
      const id = JSON.parse(init.body).identity;
      return Response.json({ token: id, record: { id, verified: true } });
    }
    const token = init.headers.get("Authorization");
    requests.push(token);
    if (token === "first") { started.resolve(); return pending.promise; }
    return Response.json({ cursor: 22, fullResync: true, hasMore: false, changes: [], results: [] });
  };
  try {
    const stale = cloud.signIn("first", "test");
    await started.promise;
    cloud.signOut();
    await cloud.signIn("second", "test");
    journalStore.replaceJournals("guest", journal(ride), false);
    pending.resolve(Response.json({
      cursor: 11, fullResync: false, hasMore: true, results: [],
      changes: [{ entityType: "journal", entityId: "j", payload: { name: "Private" }, revision: 1 }, change(ride)],
    }));
    await stale;
    assert.deepEqual(requests, ["first", "second"]);
    assert.equal(cloud.namespace, "account:second");
    assert.equal(journalStore.cursor("account:second"), 22);
    assert.equal(memory.has("buslogger:data:account:first"), false);
    assert.deepEqual(journalStore.loadJournals("guest"), journal(ride));
  } finally { cloud.signOut(); journalStore.deleteNamespace("guest"); globalThis.fetch = original; }
});

test("late token refreshes cannot undo sign-out", async () => {
  const original = globalThis.fetch;
  const session = { token: "token", record: { id: "late-refresh", verified: true } };
  const pending = Promise.withResolvers();
  globalThis.fetch = async (url) => {
    if (String(url).includes("auth-with-password")) return Response.json(session);
    if (String(url).includes("auth-refresh")) return pending.promise;
    return Response.json({ cursor: 0, fullResync: true, hasMore: false, changes: [], results: [] });
  };
  try {
    await cloud.signIn("late-refresh", "test");
    const stale = cloud.refresh();
    cloud.signOut();
    pending.resolve(Response.json(session));
    await stale;
    assert.equal(cloud.signedIn, false);
    assert.equal(cloud.getSnapshot().state.kind, "disabled");
    assert.equal(memory.has("buslogger:session"), false);
  } finally { cloud.signOut(); globalThis.fetch = original; }
});

test("queued entry kinds require explicit server support, then sync unchanged", async () => {
  const original = globalThis.fetch, ns = "account:kind-server";
  journalStore.replaceJournals(ns, journal({ ...ride, entryKind: "sighting" }), true);
  const before = journalStore.pendingMutations(ns);
  const writes = [];
  let supportsEntryKind = false;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) return Response.json({ token: "fixture", record: { id: "kind-server", verified: true } });
    const { mutations } = JSON.parse(init.body);
    writes.push(...mutations);
    return Response.json({ supportsEntryKind, cursor: 3, fullResync: true, hasMore: false,
      results: mutations.map(() => ({ revision: 1 })),
      changes: mutations.map((m) => ({ entityType: m.entityType, entityId: m.entityId, revision: 1, action: "upsert", payload: m.payload })),
    });
  };
  try {
    await assert.rejects(cloud.signIn("user", "test"), /ride and sighting update/);
    assert.deepEqual(writes, []);
    assert.deepEqual(journalStore.pendingMutations(ns), before);
    supportsEntryKind = true;
    await cloud.sync();
    assert.equal(writes.find((m) => m.entityType === "entry").payload.entryKind, "sighting");
    assert.equal(journalStore.loadJournals(ns)[0].entries[0].entryKind, "sighting");
    assert.equal(journalStore.pendingCount(ns), 0);
  } finally { cloud.signOut(); globalThis.fetch = original; }
});

test("an explicit open ride survives reload and import, incomplete historical rides stay closed", async () => {
  const ns = "guest:open-ride";
  const old = { ...ride, entryKind: "ride", timeOfSighting: "09:20:00", boardingStation: board };
  const open = { ...old, isOpen: true };
  assert.equal(rideFields(old).isOpen, undefined);
  assert.throws(() => rideFields({ ...old, isOpen: "true" }), /open log/);
  for (const patch of [{ entryKind: "sighting" }, { entryKind: "unknown" }, { timeOfSighting: "" }, { exitTime: "10:30" }, { exitStation: exit }]) {
    assert.equal(rideFields({ ...open, ...patch }).isOpen, false);
  }
  journalStore.replaceJournals(ns, journal(open), false);
  const [saved] = await journalStore.exclusive(ns, () => journalStore.loadJournals(ns));
  assert.equal(saved.entries[0].isOpen, true);
  assert.deepEqual(decodeJournalImport(JSON.stringify(saved), []), saved);
  assert.match(describeConflict({ entityType: "entry", localPayload: open, cloudPayload: old }).localSummary, /open log/);
  const closed = { ...saved.entries[0], isOpen: false, exitTime: "10:00:00", exitStation: exit };
  journalStore.replaceJournals(ns, journal(closed), false);
  const [updated] = await journalStore.exclusive(ns, () => journalStore.loadJournals(ns));
  assert.equal(updated.entries.length, 1);
  assert.deepEqual(updated.entries[0], { ...closed, exitStation: normalizeStationSelection(exit) });
});

test("open and close mutations stay queued on old servers, then sync in order", async () => {
  const original = globalThis.fetch, ns = "account:open-server";
  const open = { ...ride, entryKind: "ride", timeOfSighting: "09:20:00", isOpen: true };
  const writes = [];
  let supportsOpenLogs = false;
  journalStore.replaceJournals(ns, journal(open), true);
  journalStore.replaceJournals(ns, journal({ ...open, exitTime: "10:00:00", isOpen: false }), true);
  const before = journalStore.pendingMutations(ns);
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) return Response.json({ token: "fixture", record: { id: "open-server", verified: true } });
    const { mutations } = JSON.parse(init.body);
    writes.push(...mutations);
    return Response.json({ supportsOpenLogs, supportsEntryKind: true, cursor: writes.length, fullResync: false, hasMore: false,
      results: mutations.map(m => ({ revision: m.baseRevision + 1 })),
      changes: mutations.map(m => ({ entityType: m.entityType, entityId: m.entityId, revision: m.baseRevision + 1, action: "upsert", payload: m.payload })),
    });
  };
  try {
    await assert.rejects(cloud.signIn("user", "test"), /open log update/);
    assert.deepEqual(writes, []);
    assert.deepEqual(journalStore.pendingMutations(ns), before);
    supportsOpenLogs = true;
    await cloud.sync();
    assert.deepEqual(writes.filter(m => m.entityType === "entry").map(m => [m.entityId, m.baseRevision, m.payload.isOpen]),
      [[ride.id, 0, true], [ride.id, 1, false]]);
    assert.equal(journalStore.pendingCount(ns), 0);
    assert.equal(journalStore.loadJournals(ns)[0].entries[0].isOpen, false);
  } finally { cloud.signOut(); globalThis.fetch = original; }
});

test("a downgraded sync response preserves open state unless an exit arrives", () => {
  const ns = "account:open-downgrade";
  const old = { ...ride, entryKind: "ride", timeOfSighting: "09:20:00" };
  journalStore.replaceJournals(ns, journal({ ...old, isOpen: true }), false);
  const snapshot = { cursor: 4, fullResync: true, hasMore: false, results: [], changes: [
    { entityType: "journal", entityId: "j", revision: 1, action: "upsert", payload: { id: "j", name: "Trips" } }, change(old),
  ] };
  journalStore.commitSyncPage(ns, [], snapshot);
  assert.equal(journalStore.loadJournals(ns)[0].entries[0].isOpen, true);
  journalStore.commitSyncPage(ns, [], { ...snapshot, fullResync: false, changes: [change({ ...old, exitTime: "10:00" }, 5)] });
  assert.ok(!journalStore.loadJournals(ns)[0].entries[0].isOpen);
});
