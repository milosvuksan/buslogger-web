import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { decodeJournalImport, earlierExit, journalStore, mergeJournals, rideFields } from "../app/lib/store.ts";
import { describeConflict } from "../app/lib/conflicts.ts";

const memory = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k),
} });
const ride = { id: "e", garageNumber: "72", lineNumber: "A", lineTitle: "", busModel: "", busSize: "",
  dateOfSighting: "2026-10-24", timeOfSighting: "23:50:00", exitTime: "00:10:00" };
const confirmed = { ...ride, exitNextDay: true };
const journal = (entry) => [{ id: "j", name: "Trips", entries: [entry] }];
const read = (ns) => journalStore.loadJournals(ns)[0].entries[0];
const change = (entry) => ({ entityType: "entry", entityId: entry.id, revision: 2, action: "upsert", payload: { ...entry, journalId: "j" } });
const snapshot = (entry) => ({ cursor: 2, fullResync: true, hasMore: false, results: [], changes: [
  { entityType: "journal", entityId: "j", revision: 1, action: "upsert", payload: { id: "j", name: "Trips" } }, change(entry),
] });

test("offer overnight confirmation only when both valid clocks are reversed", () => {
  assert.ok(earlierExit("23:50", "00:00:00"));
  assert.ok(earlierExit("08:00:01", "08:00"));
  for (const [start, end] of [["08:00:00", "08:00"], ["08:00", "09:00"], ["", "01:30"], ["23:00", ""], ["25:12", "01:03"]]) {
    assert.equal(earlierExit(start, end), false);
  }
});

test("legacy imports retain omission, booleans survive missing or inconsistent times, rekeying and merges", async () => {
  assert.equal("exitNextDay" in rideFields(ride), false);
  const ns = "guest:overnight-import";
  const entries = [ride, confirmed, { ...ride, exitNextDay: false }, { ...confirmed, exitTime: "23:50" },
    { ...confirmed, exitTime: "23:59" }, { ...confirmed, timeOfSighting: undefined }];
  const imported = decodeJournalImport(JSON.stringify({ id: "j", name: "Trips", entries }), journal(ride));
  const merged = mergeJournals([...journal(ride), imported], imported.id, "j");
  journalStore.replaceJournals(ns, merged, false);
  const saved = await journalStore.exclusive(ns, () => journalStore.loadJournals(ns)[0].entries);
  assert.equal(saved.length, entries.length + 1);
  for (const e of imported.entries) assert.deepEqual(saved.find((row) => row.id === e.id), e);
  for (const bad of [0, 1, null, "true", "false", {}]) {
    assert.throws(() => decodeJournalImport(JSON.stringify(journal({ ...ride, exitNextDay: bad })[0]), []), /Invalid exit day/);
  }
});

test("downgraded servers preserve a matching confirmation across snapshots and deltas, explicit false wins", () => {
  const ns = "account:overnight-legacy";
  journalStore.replaceJournals(ns, journal(confirmed), false);
  journalStore.commitSyncPage(ns, [], snapshot(ride));
  assert.deepEqual(read(ns), confirmed);
  journalStore.commitSyncPage(ns, [], { ...snapshot(ride), fullResync: false, changes: [change({ ...ride, lineNumber: "B" })] });
  assert.deepEqual(read(ns), { ...confirmed, lineNumber: "B" });
  journalStore.commitSyncPage(ns, [], snapshot({ ...ride, exitNextDay: false }));
  assert.equal(read(ns).exitNextDay, false);
  journalStore.replaceJournals(ns, journal(confirmed), false);
  assert.throws(() => journalStore.commitSyncPage(ns, [], snapshot({ ...ride, exitNextDay: 1 })), /Invalid exit day/);
  assert.deepEqual(read(ns), confirmed);
  journalStore.commitSyncPage(ns, [], snapshot({ ...ride, id: "different" }));
  assert.equal(read(ns).exitNextDay, undefined);
});

test("same-day edits after a false snapshot need no new capability, conflict details distinguish the overnight choice", () => {
  const ns = "account:overnight-default";
  const ordinary = { ...ride, exitTime: "23:55:00", exitNextDay: false };
  journalStore.commitSyncPage(ns, [], { ...snapshot(ordinary), supportsExitNextDay: true });
  journalStore.replaceJournals(ns, journal({ ...ordinary, lineNumber: "B" }), true);
  const [mutation] = journalStore.pendingMutations(ns);
  assert.equal("exitNextDay" in mutation.payload, false);
  const view = describeConflict({ entityType: "entry", localPayload: confirmed, cloudPayload: ride });
  assert.match(view.localSummary, /next day/);
  assert.doesNotMatch(view.cloudSummary, /next day/);
});

// Transpile the browser API's parameter properties and use the same store singleton as the UI.
const compile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const apiModule = asModule(compile(await readFile(new URL("../app/lib/api.ts", import.meta.url), "utf8")));
const cloudSource = compile(await readFile(new URL("../app/lib/cloud.ts", import.meta.url), "utf8"))
  .replace('"./api"', JSON.stringify(apiModule)).replace('"./store"', JSON.stringify(new URL("../app/lib/store.ts", import.meta.url).href));
const { cloud } = await import(asModule(cloudSource));

test("server capability gates both confirming and clearing overnight, then replays each edit exactly once", async () => {
  const ns = "account:overnight-server", original = globalThis.fetch, sent = [];
  let supported = false;
  journalStore.replaceJournals(ns, journal(confirmed), true);
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("auth-with-password")) return Response.json({ token: "fixture", record: { id: "overnight-server", verified: true } });
    const { mutations } = JSON.parse(init.body);
    sent.push(...mutations);
    return Response.json({ supportsExitNextDay: supported, cursor: sent.length, hasMore: false, fullResync: false,
      results: mutations.map((m) => ({ revision: m.baseRevision + 1 })),
      changes: mutations.map((m) => ({ entityType: m.entityType, entityId: m.entityId, revision: m.baseRevision + 1, action: "upsert", payload: m.payload })),
    });
  };
  try {
    for (const nextDay of [true, false]) {
      if (!nextDay) journalStore.replaceJournals(ns, journal({ ...ride, exitNextDay: false }), true);
      const before = journalStore.pendingMutations(ns);
      supported = false;
      await assert.rejects(nextDay ? cloud.signIn("user", "test") : cloud.sync(), /overnight ride update/);
      assert.deepEqual(journalStore.pendingMutations(ns), before);
      assert.deepEqual(sent, []);
      supported = true;
      await cloud.sync();
      assert.deepEqual(sent.filter((m) => m.entityType === "entry").map((m) => m.payload.exitNextDay), [nextDay]);
      assert.equal(journalStore.pendingCount(ns), 0);
      assert.equal(read(ns).exitNextDay, nextDay);
      sent.length = 0;
    }
  } finally { cloud.signOut(); globalThis.fetch = original; }
});
