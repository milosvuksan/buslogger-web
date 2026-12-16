import assert from "node:assert/strict";
import test from "node:test";
import { buildRidePeriods, durationLabel } from "../app/lib/analytics.ts";

const ride = (dateOfSighting, timeOfSighting = "08:00", exitTime = "08:10", garageNumber = "100", lineNumber = "4") =>
  ({ dateOfSighting, timeOfSighting, exitTime, garageNumber, lineNumber, entryKind: "ride" });

test("calendar week crosses New Year while calendar month and year restart", () => {
  const data = [ride("2024-02-29"), ride("2024-12-29"),
    { ...ride("2024-12-30", "23:55", "00:05"), exitNextDay: true },
    { ...ride("2024-12-31", "23:55", "00:05"), exitNextDay: true },
    ride("2025-01-01"), ride("2025-01-02"), ride("2024-02-30")];
  const { periods, excludedDates } = buildRidePeriods(data, "2025-01-01");
  assert.deepEqual(periods.map(p => p.rides), [3, 1, 1, 5]);
  assert.deepEqual(periods.map(p => p.seconds), [1800, 600, 600, 3000]);
  assert.equal(excludedDates, 2);
  assert.equal(periods[0].start, "2024-12-30");
  assert.equal(buildRidePeriods(data, "2024-12-30").periods[0].rides, 1);
});

test("only confirmed positive spans count, preserving second precision and missing-time coverage", () => {
  const d = "2024-02-29";
  const data = [{ ...ride(d,"23:59:30","00:00"), exitNextDay: true },
    ride(d,"00:00","00:00:30"), ride(d,"09:30","09:15"), ride(d,"09:00","09:00"),
    ride(d,"","08:00"), ride(d,"24:00","09:10"), ride(d,"10:00",""),
    { ...ride(d), entryKind:"sighting" }, { ...ride(d), entryKind: undefined }];
  const p = buildRidePeriods(data,d).periods.at(-1);
  assert.deepEqual([p.rides,p.timed,p.unconfirmed,p.duration,p.average,p.longestDetail], [7,2,1,"1m","30s","2 rides tied"]);
  assert.equal(durationLabel("23:50", "00:15", false), "");
  assert.equal(durationLabel("09:00", "09:15", true), "");
  assert.equal(durationLabel("23:50", "00:15", true), "25m");
});

test("the most ridden vehicle, most cumulative time, and longest ride can be three different buses", () => {
  const d = "2025-03-01";
  const data = [ride(d),ride(d),ride(d,"07:10",""),ride(d,"11:00","11:25","222","7a"),
    ride(d,"11:00","11:30","222","7A"),ride(d,"15:00","15:40","333","")];
  const p = buildRidePeriods(data, d).periods.at(-1);
  assert.equal(p.mostRidden, "#100 · 3 rides");
  assert.equal(p.mostTime, "#222 · 55m");
  assert.equal(p.longest, "40m");
  assert.equal(p.longestDetail, "#333 · " + d);
  assert.equal(p.byLineTime[0].label, "7A");
  assert.equal(p.byLineTime[0].rides, 2);
  assert.equal(p.activeDays, 1);
  assert.equal(p.duration, "1h 55m");
  assert.equal(p.average, "23m");
  assert.equal(p.buses[0].timed, 2);
});

test("unknown durations stay unknown, vehicles with tied counts are reported together", () => {
  const d = "2024-06-10";
  const p = buildRidePeriods([ride(d,"08:00",""), ride(d,"08:00","","200")],d).periods[0];
  assert.equal(p.mostRidden, "2 buses tied · 1 ride");
  assert.deepEqual(p.byBusTime, []);
  assert.deepEqual([p.duration,p.longest,p.average,p.mostTime], ["—","—","—","—"]);
  assert.equal(buildRidePeriods([],d).periods[0].rides, 0);
});

import { buildJourneyStats } from "../app/lib/analytics.ts";
import { periodEntries, ridePatterns } from "../app/lib/ridePatterns.ts";

test("ride patterns use one range and the median excludes incomplete trips and sightings", () => {
  const entries = [
    ride("2024-12-25"), ride("2024-12-26"),
    { ...ride("2024-12-31","23:55","00:10"), exitNextDay:true },
    ride("2025-01-01","09:00",""), { ...ride("2025-01-01"), entryKind:"sighting" },
    ride("2025-01-02"), ride("2024-12-32")
  ];
  const today = "2025-01-01";
  const last7 = periodEntries(entries,"last7",today);
  assert.equal(last7.length,4);
  const { totals, monthly, weekdays } = ridePatterns(last7, today);
  assert.equal(totals.median,"12m 30s");
  assert.equal(totals.rides,3);
  assert.equal(weekdays[2].value,1);
  assert.deepEqual(monthly.map(p => p.value),[2,1]);
  assert.equal(periodEntries(entries,"week",today).length,3);
  assert.equal(periodEntries(entries,"month",today).length,2);
});

test("frequent pairs distinguish direction and city and ignore incomplete entries", () => {
  const a = { stationId:"A", nameSnapshot:"Start" }, b = { stationId:"B", nameSnapshot:"End" };
  const trip = { ...ride("2024-10-01"), boardingStation:a, exitStation:b };
  const { pairs } = buildJourneyStats([trip,trip,{ ...trip, boardingStation:b,exitStation:a },
    { ...trip, networkId:"belgrade" },{ ...trip, entryKind:"sighting" },{ ...trip,exitStation:null }]);
  assert.deepEqual(pairs.map(p => p.rides),[2,1,1]);
  assert.equal(pairs[0].name,"Start → End");
});
