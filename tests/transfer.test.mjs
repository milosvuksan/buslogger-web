import assert from "node:assert/strict";
import test from "node:test";
import { canTransfer } from "../app/lib/transfer.ts";

const ride = {
  entryKind: "ride", isOpen: true, dateOfSighting: "2026-12-15", timeOfSighting: "08:10",
};

test("a transfer closes the previous ride only at a valid same-day boarding time", () => {
  assert.ok(canTransfer(ride, { ...ride, timeOfSighting: "08:10:00" }));
  assert.ok(canTransfer(ride, { ...ride, timeOfSighting: "08:15" }));
  for (const change of [
    { timeOfSighting: "08:09:59" }, { dateOfSighting: "2026-12-16" },
    { timeOfSighting: "" }, { timeOfSighting: "25:00" },
  ]) assert.equal(canTransfer(ride, { ...ride, ...change }), false);
});

test("transfers require two open rides without existing exit details", () => {
  for (const change of [
    { isOpen: false }, { entryKind: "sighting" }, { entryKind: "unknown" },
    { exitTime: "08:50" }, { exitStation: { stationId: "A" } },
  ]) {
    const ineligible = { ...ride, ...change };
    assert.equal(canTransfer(ride, ineligible), false);
    assert.equal(canTransfer(ineligible, ride), false);
  }
});
