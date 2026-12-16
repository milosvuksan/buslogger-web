import { BG, vehicleKey, lineKey, groupKey } from "./identity.ts";
import { lookup, modeLabel } from "./fleet.js";
// Ports of the app's shared analytics (JournalAnalytics.kt, LogbookView.kt, BusCoreUtils.kt, DateUtils.kt)
// so the web shows exactly the same numbers as Android and iOS.
import type { JournalEntry, Point } from "./types";

const DAY = 86_400_000;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Days since the epoch for an ISO `yyyy-MM-dd` date, or null when it does not parse. */
export function dayNumber(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.slice(0, 10));
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return time / DAY;
}

export function isoFromDay(day: number): string { return new Date(day * DAY).toISOString().slice(0, 10); }

/** Today's date in the browser's time zone, like the app's currentDateIsoString(). */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function sanitizeGarageNumber(value: string): string { return value.replace(/\D/g, ""); }

export function getBusModelFromGarage(garage: string): string {
  const n = parseInt(sanitizeGarageNumber(garage), 10);
  if (Number.isNaN(n)) return "Unknown";
  if (n >= 700 && n <= 899) return "Neobus";
  if (n >= 900 && n <= 948) return "Irisbus";
  if (n >= 949 && n <= 990) return "Ikarbus";
  if (n >= 991 && n <= 997) return "Feniksbus";
  if (n >= 998 && n <= 1039) return "Mercedes";
  if (n >= 1040 && n <= 1089) return "BMC";
  if (n >= 1090 && n <= 1099) return "Solaris";
  if (n >= 1100 && n <= 1114) return "Hess";
  if (n >= 1115 && n <= 1132) return "Solaris";
  if (n >= 1133 && n <= 1140) return "Ikarbus";
  return "Unknown";
}

/** Brand logo for a garage number, matching the app's getLogoResourceForGarage. */
export function logoForGarage(garage: string): string {
  const n = parseInt(sanitizeGarageNumber(garage), 10);
  const file = Number.isNaN(n) ? "gspns.jpg"
    : n >= 700 && n <= 810 ? "neobus.png"
    : n >= 811 && n <= 815 ? "volvo.png"
    : n >= 816 && n <= 899 ? "neobus.png"
    : n >= 900 && n <= 948 ? "irisbus.png"
    : n >= 949 && n <= 990 ? "ikarbus.png"
    : n >= 991 && n <= 997 ? "feniksbus.png"
    : n >= 998 && n <= 1039 ? "mercedes.png"
    : n >= 1040 && n <= 1089 ? "bmc.png"
    : n >= 1090 && n <= 1099 ? "solaris.jpg"
    : n >= 1100 && n <= 1114 ? "hess.png"
    : n >= 1115 && n <= 1132 ? "solaris.jpg"
    : n >= 1133 && n <= 1140 ? "ikarbus.png"
    : "gspns.jpg";
  return `/logos/${file}`;
}

export function getGarageRange(garage: string): string {
  const n = parseInt(sanitizeGarageNumber(garage), 10);
  if (n >= 700 && n <= 799) return "7xx";
  if (n >= 800 && n <= 899) return "8xx";
  if (n >= 900 && n <= 999) return "9xx";
  if (n >= 1000 && n <= 1099) return "10xx";
  if (n >= 1100 && n <= 1199) return "11xx";
  return "Other";
}

export function modelOf(entry: JournalEntry): string {
  return entry.busModel.trim() || (entry.networkId === BG ? lookup(entry.mode,entry.garageNumber,entry.operatorId)?.model || "Unknown" : getBusModelFromGarage(entry.garageNumber));
}

function counts(values: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
  return map;
}

function ranked(values: string[], limit: number): Point[] {
  return [...counts(values)].map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value).slice(0, limit);
}

function monthLabel(day: number): string { return isoFromDay(day).slice(0, 7); }

export function weekdayOf(day: number): string { return WEEKDAYS[(new Date(day * DAY).getUTCDay() + 6) % 7]; }

export function calculateCurrentStreak(entries: JournalEntry[]): number {
  const days = [...new Set(entries.map((e) => dayNumber(e.dateOfSighting)).filter((d): d is number => d !== null))].sort((a, b) => b - a);
  if (!days.length) return 0;
  let streak = 1;
  for (let i = 0; i < days.length - 1; i++) {
    if (days[i] - days[i + 1] === 1) streak++; else break;
  }
  return streak;
}

function uniqueCount(values: string[]): number { return new Set(values.filter((v) => v.trim())).size; }

export function buildHomeStats(entries: JournalEntry[]) {
  const totalLogs = entries.length;
  const uniqueBuses = uniqueCount(entries.map(vehicleKey));
  const numbered = entries.filter(e => vehicleKey(e)).length;
  return {
    totalLogs,
    uniqueBuses,
    uniqueLines: uniqueCount(entries.map(lineKey)),
    currentStreak: calculateCurrentStreak(entries),
    repeatRatePercent: numbered ? Math.floor(Math.max(0, numbered - uniqueBuses) / numbered * 100) : 0,
  };
}

export type InsightsSummary = ReturnType<typeof buildInsightsSummary>;

export function buildInsightsSummary(entries: JournalEntry[]) {
  const totalLogs = entries.length;
  const uniqueBuses = uniqueCount(entries.map(vehicleKey));
  const numbered = entries.filter(e => vehicleKey(e)).length;
  const topLines = ranked(entries.map(lineKey).filter((l) => l.trim()), 6);
  const topModels = ranked(entries.map(modelOf).filter((m) => m.trim()), 6);
  const order = ["7xx", "8xx", "9xx", "10xx", "11xx", "Other"];
  const garageRanges = [...counts(entries.filter(e => vehicleKey(e)).map((e) => e.networkId === BG ? "BG · " + modeLabel(e.mode) : getGarageRange(e.garageNumber)))]
    .map(([label, value]) => ({ label, value })).sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  const days = entries.map((e) => dayNumber(e.dateOfSighting)).filter((d): d is number => d !== null).sort((a, b) => a - b);
  const weekdayCounts = counts(days.map(weekdayOf));
  const monthlyActivity = [...counts(days.map(monthLabel))].map(([label, value]) => ({ label, value }))
    .sort((a, b) => a.label.localeCompare(b.label));
  let longestGapDays = 0;
  for (let i = 1; i < days.length; i++) longestGapDays = Math.max(longestGapDays, days[i] - days[i - 1]);
  const busiest = monthlyActivity.reduce<Point | null>((best, p) => (!best || p.value > best.value ? p : best), null);
  return {
    totalLogs,
    uniqueBuses,
    currentStreak: calculateCurrentStreak(entries),
    repeatRatePercent: numbered ? Math.floor(Math.max(0, numbered - uniqueBuses) / numbered * 100) : 0,
    singleBuses: entries.filter((e) => e.busSize.toLowerCase() === "single").length,
    doubleBuses: entries.filter((e) => e.busSize.toLowerCase() === "double").length,
    topLineLabel: topLines[0]?.label ?? "No route data",
    topLineCount: topLines[0]?.value ?? 0,
    topModelLabel: topModels[0]?.label ?? "Unknown",
    topModelCount: topModels[0]?.value ?? 0,
    busiestMonthLabel: busiest?.label ?? "No data",
    busiestMonthCount: busiest?.value ?? 0,
    longestGapDays,
    topLines,
    topModels,
    garageRanges,
    weekdayActivity: WEEKDAYS.map((label) => ({ label, value: weekdayCounts.get(label) ?? 0 })),
    monthlyActivity,
  };
}

/** `2026-03` → `Mar`. */
export function shortMonth(label: string): string { return MONTH_NAMES[Number(label.slice(5, 7)) - 1] ?? label; }

/** `2026-03` → `Mar 2026`. */
export function longMonth(label: string): string { return /^\d{4}-\d{2}$/.test(label) ? `${shortMonth(label)} ${label.slice(0, 4)}` : label; }

/** Ride counts for each of the last [days] days ending today, oldest first. */
export function buildDailyActivity(entries: JournalEntry[], days: number, today = todayIso()): Point[] {
  const end = dayNumber(today);
  if (end === null || days <= 0) return [];
  const start = end - days + 1;
  const byDay = counts(entries.map((e) => dayNumber(e.dateOfSighting)).filter((d): d is number => d !== null && d >= start && d <= end).map(String));
  return Array.from({ length: days }, (_, i) => ({ label: isoFromDay(start + i), value: byDay.get(String(start + i)) ?? 0 }));
}

/** Buses whose first ever ride is within the last [days] days. */
export function countNewBuses(entries: JournalEntry[], days: number, today = todayIso()): number {
  const end = dayNumber(today);
  if (end === null || days <= 0) return 0;
  const start = end - days + 1;
  const first = new Map<string, number>();
  for (const e of entries) {
    const day = dayNumber(e.dateOfSighting);
    if (!e.garageNumber.trim() || day === null) continue;
    first.set(vehicleKey(e), Math.min(first.get(vehicleKey(e)) ?? Infinity, day));
  }
  return [...first.values()].filter((d) => d >= start && d <= end).length;
}

export type LogbookSort = "GARAGE_ASC" | "GARAGE_DESC" | "NEWEST" | "OLDEST" | "MOST" | "FEWEST";
export const SORT_LABELS: Record<LogbookSort, string> = {
  GARAGE_ASC: "Garage no. ↑", GARAGE_DESC: "Garage no. ↓", NEWEST: "Newest ride", OLDEST: "Oldest ride", MOST: "Most rides", FEWEST: "Fewest rides",
};

export type LogbookRange = "ALL" | "D7" | "D30" | "D90" | "Y1";
export const RANGES: Record<LogbookRange, { label: string; days: number | null }> = {
  ALL: { label: "All time", days: null }, D7: { label: "Last 7 days", days: 7 }, D30: { label: "Last 30 days", days: 30 },
  D90: { label: "Last 90 days", days: 90 }, Y1: { label: "Last 12 months", days: 365 },
};

export function inDateRange(entry: JournalEntry, range: LogbookRange, today = todayIso()): boolean {
  const days = RANGES[range].days;
  if (days === null) return true;
  const date = dayNumber(entry.dateOfSighting);
  const end = dayNumber(today);
  return date !== null && end !== null && date >= end - days + 1 && date <= end;
}

export type LogbookGroup = { garageNumber: string; entries: JournalEntry[]; latest: string; earliest: string };

function garageKey(garage: string): number { const n = Number(garage); return Number.isInteger(n) && garage.trim() !== "" ? n : Number.MAX_SAFE_INTEGER; }

/** Groups entries by garage number (newest first inside a group) and orders the groups like the app. */
export function groupEntries(entries: JournalEntry[], sort: LogbookSort): LogbookGroup[] {
  const map = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const group = map.get(groupKey(e));
    if (group) group.push(e);
    else map.set(groupKey(e), [e]);
  }
  const key = (entry: JournalEntry) => `${entry.dateOfSighting} ${entry.timeOfSighting ?? ""}`;
  const groups = [...map].map(([garageNumber, list]) => {
    list.sort((a, b) => key(b).localeCompare(key(a)));
    return { garageNumber, entries: list, latest: key(list[0]), earliest: key(list[list.length - 1]) };
  });
  const byGarage = (a: LogbookGroup, b: LogbookGroup) => garageKey(a.garageNumber) - garageKey(b.garageNumber) || a.garageNumber.localeCompare(b.garageNumber);
  const comparators: Record<LogbookSort, (a: LogbookGroup, b: LogbookGroup) => number> = {
    GARAGE_ASC: byGarage,
    GARAGE_DESC: (a, b) => {
      const an = Number.isInteger(Number(a.garageNumber)), bn = Number.isInteger(Number(b.garageNumber));
      if (an !== bn) return an ? -1 : 1;
      return (Number(b.garageNumber) || 0) - (Number(a.garageNumber) || 0) || a.garageNumber.localeCompare(b.garageNumber);
    },
    NEWEST: (a, b) => b.latest.localeCompare(a.latest) || byGarage(a, b),
    OLDEST: (a, b) => a.earliest.localeCompare(b.earliest) || byGarage(a, b),
    MOST: (a, b) => b.entries.length - a.entries.length || byGarage(a, b),
    FEWEST: (a, b) => a.entries.length - b.entries.length || byGarage(a, b),
  };
  return groups.sort(comparators[sort]);
}

export function percent(value: number, total: number): number { return total > 0 ? Math.floor(value * 100 / total) : 0; }

/** Private passenger analytics. The saved clock is local and a station ID identifies a platform. */
export function buildJourneyStats(entries: JournalEntry[]) {
  const rides = entries.filter((e) => e.entryKind === "ride");
  const sightings = entries.filter((e) => e.entryKind === "sighting").length;
  const hours = Array<number>(24).fill(0);
  const weekdays = WEEKDAYS.map(() => Array<number>(24).fill(0));
  const pairs = new Map<string, { id: string; name: string; rides: number }>();
  const stations = new Map<string, { id: string; name: string; boarding: number; exit: number; rides: number }>();
  let knownTimes = 0, knownDays = 0, boardings = 0, exits = 0, both = 0;
  for (const ride of rides) {
    const clock = ride.timeOfSighting;
    if (clock && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(clock)) {
      const hour = Number(clock.slice(0, 2));
      hours[hour]++;
      knownTimes++;
      const day = dayNumber(ride.dateOfSighting);
      if (day !== null) {
        weekdays[WEEKDAYS.indexOf(weekdayOf(day))][hour]++;
        knownDays++;
      }
    }
    if (ride.boardingStation && ride.exitStation) {
      both++;
      const from = ride.boardingStation, to = ride.exitStation;
      const id = JSON.stringify([ride.networkId || "novi_sad", from.stationId, to.stationId]);
      const name = (ride.networkId === BG ? "BG · " : "") + from.nameSnapshot + " → " + to.nameSnapshot;
      const pair = pairs.get(id) ?? { id, name, rides: 0 };
      pair.rides++;
      pairs.set(id, pair);
    }
    for (const key of ["boardingStation", "exitStation"] as const) {
      const station = ride[key];
      if (!station) continue;
      const id = station.stationId;
      const keyId = (ride.networkId || "novi_sad") + ":" + id;
      const row = stations.get(keyId) ?? { id, name: (ride.networkId === BG ? "BG · " : "") + station.nameSnapshot, boarding: 0, exit: 0, rides: 0 };
      if (key === "boardingStation") { row.boarding++; boardings++; }
      else { row.exit++; exits++; }
      if (key === "boardingStation" || id !== ride.boardingStation?.stationId) row.rides++;
      stations.set(keyId, row);
    }
  }
  const peak = Math.max(...hours);
  return {
    rides: rides.length, sightings, unknown: entries.length - rides.length - sightings,
    hours, weekdays, knownTimes, knownDays, boardings, exits, both, peak,
    peakHours: hours.flatMap((count, hour) => peak && count === peak ? [hour] : []),
    pairs: [...pairs.values()].sort((a, b) => b.rides - a.rides || a.name.localeCompare(b.name)),
    stations: [...stations.values()].sort((a, b) => b.rides - a.rides || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  };
}

function clockSeconds(raw?: string) {
  const value = raw?.trim();
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)) return null;
  const [h, m, s = 0] = value.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

function rideSeconds(start: number | null, end: number | null, nextDay: boolean) {
  if (start === null || end === null || start === end || nextDay !== (end < start)) return null;
  return end - start + (nextDay ? 86400 : 0);
}

function durationText(seconds: number) {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return [h && h + "h", m && m + "m", s && s + "s"].filter(Boolean).join(" ") || "0m";
}

export function durationLabel(boarding: string, exit: string, nextDay: boolean) {
  const seconds = rideSeconds(clockSeconds(boarding), clockSeconds(exit), nextDay);
  return seconds === null ? "" : durationText(seconds);
}

type RideTotals = { rides: number; timed: number; seconds: number };
type RideRank = RideTotals & { label: string; duration: string };

function rankRides(groups: Map<string, RideTotals>): RideRank[] {
  return Array.from(groups, ([label, totals]) => ({
    label, ...totals, duration: totals.timed ? durationText(totals.seconds) : "—",
  })).sort((a, b) => b.rides - a.rides || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

function leaders(rows: RideRank[], time: boolean) {
  const top = rows[0];
  if (!top) return "—";
  const ties = rows.filter(r => time ? r.seconds === top.seconds : r.rides === top.rides).length;
  const label = ties > 1 ? ties + " buses tied" : top.label.startsWith("BG ·") ? top.label : "#" + top.label;
  return label + " · " + (time ? top.duration : top.rides === 1 ? "1 ride" : top.rides + " rides");
}

function addRide(totals: RideTotals, span: number | null) {
  totals.rides++;
  if (span !== null) { totals.timed++; totals.seconds += span; }
}

function addGroup(groups: Map<string, RideTotals>, label: string, span: number | null) {
  if (!label) return;
  const row = groups.get(label) ?? { rides: 0, timed: 0, seconds: 0 };
  addRide(row, span);
  groups.set(label, row);
}

/** The weekly chart counts all logs. Only confirmed ride spans contribute time. */
export function overviewActivity(entries: JournalEntry[], today = todayIso()) {
  const activity = buildDailyActivity(entries, 7, today);
  const end = dayNumber(today)!;
  const totals = { rides: 0, timed: 0, seconds: 0 };
  const counts = new Map<string, {entry: JournalEntry; count: number}>();
  for (const entry of entries) {
    const day = dayNumber(entry.dateOfSighting);
    if (day === null || day > end) continue;
    if (day >= end - 6 && entry.entryKind === "ride" && entry.dateOfSighting.length === 10) {
      addRide(totals, rideSeconds(clockSeconds(entry.timeOfSighting), clockSeconds(entry.exitTime), entry.exitNextDay === true));
    }
    const key = lineKey(entry).toUpperCase();
    if (!key) continue;
    const row = counts.get(key);
    if (row) row.count++;
    else counts.set(key, {entry, count: 1});
  }
  const lines = [...counts.values()].sort((a, b) => b.count - a.count ||
    lineKey(a.entry).localeCompare(lineKey(b.entry), "en", {numeric: true})).slice(0, 3);
  return {
    activity, lines, total: activity.reduce((sum, day) => sum + day.value, 0),
    duration: totals.timed ? durationText(totals.seconds) : "—",
    coverage: totals.timed + " of " + totals.rides + " rides timed",
  };
}

/** Calendar periods use the local boarding date, including the whole of a confirmed overnight ride. */
export function buildRidePeriods(entries: JournalEntry[], today = todayIso()) {
  const day = dayNumber(today)!;
  const periods = [
    { label: "This week", start: isoFromDay(day - WEEKDAYS.indexOf(weekdayOf(day))) },
    { label: "This month", start: today.slice(0, 7) + "-01" },
    { label: "This year", start: today.slice(0, 4) + "-01-01" },
    { label: "All time", start: "" },
  ].map(p => ({
    ...p, dates: new Set<string>(), totals: { rides: 0, timed: 0, seconds: 0 },
    buses: new Map<string, RideTotals>(), lines: new Map<string, RideTotals>(),
    spans: [] as number[], unconfirmed: 0, longest: 0, longestCount: 0, longestDetail: "",
  }));
  let excludedDates = 0;
  for (const entry of entries) {
    if (entry.entryKind !== "ride") continue;
    const date = entry.dateOfSighting.trim();
    if (date.length !== 10 || dayNumber(date) === null || date > today) { excludedDates++; continue; }
    const start = clockSeconds(entry.timeOfSighting), end = clockSeconds(entry.exitTime);
    const span = rideSeconds(start, end, entry.exitNextDay === true);
    const bus = vehicleKey(entry), line = entry.networkId === BG ? lineKey(entry) : entry.lineNumber.trim().toUpperCase();
    for (const p of periods) {
      if (date < p.start) continue;
      p.dates.add(date);
      addRide(p.totals, span);
      addGroup(p.buses, bus, span);
      addGroup(p.lines, line, span);
      if (!entry.exitNextDay && start !== null && end !== null && end < start) p.unconfirmed++;
      if (span !== null) p.spans.push(span);
      if (span === null || span < p.longest) continue;
      if (span === p.longest) { p.longestCount++; continue; }
      p.longest = span;
      p.longestCount = 1;
      p.longestDetail = [bus && "#" + bus, line && "Line " + line, date].filter(Boolean).join(" · ");
    }
  }
  const byTime = (rows: RideRank[]) => rows.filter(r => r.timed).sort((a,b) => b.seconds - a.seconds);
  return { excludedDates, periods: periods.map(p => {
    const buses = rankRides(p.buses), lines = rankRides(p.lines), byBusTime = byTime(buses);
    const { seconds, timed, rides } = p.totals;
    const spans = p.spans.sort((a, b) => a - b);
    const median = timed ? durationText(Math.round((spans[Math.floor((timed - 1) / 2)] + spans[Math.floor(timed / 2)]) / 2)) : "—";
    return {
      label: p.label, start: p.start || [...p.dates].sort()[0] || "", end: today, rides, timed, seconds,
      coverage: timed + " of " + rides + " timed", activeDays: p.dates.size, unconfirmed: p.unconfirmed,
      duration: timed ? durationText(seconds) : "—",
      median, average: timed ? durationText(Math.round(seconds / timed)) : "—",
      longest: p.longest ? durationText(p.longest) : "—",
      longestDetail: p.longestCount > 1 ? p.longestCount + " rides tied" : p.longestDetail,
      buses, lines, byBusTime, byLineTime: byTime(lines),
      mostRidden: leaders(buses, false), mostTime: leaders(byBusTime, true),
    };
  }) };
}
