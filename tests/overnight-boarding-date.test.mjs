import assert from "node:assert/strict";
import test from "node:test";
import { buildRidePeriods, durationLabel } from "../app/lib/analytics.ts";

test("23:55–00:10 counts 15 minutes on the boarding date only after confirmation", () => {
  const ride = {
    entryKind: "ride", garageNumber: "1092", lineNumber: "8",
    dateOfSighting: "2023-12-31", timeOfSighting: "23:55", exitTime: "00:10",
  };
  // Sunday to Monday also crosses a month and year boundary.
  const exitDate = "2024-01-01";
  const pending = buildRidePeriods([ride], exitDate).periods.at(-1);
  assert.equal(durationLabel(ride.timeOfSighting, ride.exitTime, false), "");
  assert.deepEqual([pending.rides, pending.unconfirmed, pending.timed, pending.seconds], [1, 1, 0, 0]);

  const confirmed = { ...ride, exitNextDay: true };
  const periods = buildRidePeriods([confirmed], exitDate).periods;
  const total = periods.at(-1);
  assert.equal(durationLabel(ride.timeOfSighting, ride.exitTime, true), "15m");
  assert.deepEqual([total.rides, total.unconfirmed, total.timed, total.seconds], [1, 0, 1, 900]);
  assert.equal(total.start, ride.dateOfSighting);
  for (const period of periods.slice(0, 3)) {
    assert.equal(period.rides, 0, period.label);
    assert.equal(period.seconds, 0, period.label);
  }
});
