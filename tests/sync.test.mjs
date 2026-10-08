import assert from "node:assert/strict";
import test from "node:test";

const memory = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) },
});

const { journalStore, mergeCollections } = await import("../app/lib/store.ts");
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

test("queued edits of the same ride are rebased after the server acknowledges one", () => {
  const ns = "account:test-2";
  journalStore.replaceJournals(ns, [{ id: "j", name: "A", entries: [entry("e", "900")] }], true);
  journalStore.replaceJournals(ns, [{ id: "j", name: "A", entries: [entry("e", "901")] }], true);
  journalStore.rebase(ns, "entry", "e", 7);
  assert.deepEqual(journalStore.pendingMutations(ns).filter((m) => m.entityId === "e").map((m) => m.baseRevision), [7, 7]);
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
