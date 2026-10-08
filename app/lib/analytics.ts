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
  return entry.busModel.trim() || getBusModelFromGarage(entry.garageNumber);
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
  const uniqueBuses = uniqueCount(entries.map((e) => e.garageNumber));
  return {
    totalLogs,
    uniqueBuses,
    uniqueLines: uniqueCount(entries.map((e) => e.lineNumber)),
    currentStreak: calculateCurrentStreak(entries),
    repeatRatePercent: totalLogs ? Math.floor(Math.max(0, totalLogs - uniqueBuses) / totalLogs * 100) : 0,
  };
}

export type InsightsSummary = ReturnType<typeof buildInsightsSummary>;

export function buildInsightsSummary(entries: JournalEntry[]) {
  const totalLogs = entries.length;
  const uniqueBuses = uniqueCount(entries.map((e) => e.garageNumber));
  const topLines = ranked(entries.map((e) => e.lineNumber).filter((l) => l.trim()), 6);
  const topModels = ranked(entries.map(modelOf).filter((m) => m.trim()), 6);
  const order = ["7xx", "8xx", "9xx", "10xx", "11xx", "Other"];
  const garageRanges = [...counts(entries.map((e) => getGarageRange(e.garageNumber)))]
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
    repeatRatePercent: totalLogs ? Math.floor(Math.max(0, totalLogs - uniqueBuses) / totalLogs * 100) : 0,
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
    first.set(e.garageNumber, Math.min(first.get(e.garageNumber) ?? Infinity, day));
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
  if (date === null) return false;
  return end === null || date >= end - days;
}

export type LogbookGroup = { garageNumber: string; entries: JournalEntry[]; latest: string; earliest: string };

function garageKey(garage: string): number { const n = Number(garage); return Number.isInteger(n) && garage.trim() !== "" ? n : Number.MAX_SAFE_INTEGER; }

/** Groups entries by garage number (newest first inside a group) and orders the groups like the app. */
export function groupEntries(entries: JournalEntry[], sort: LogbookSort): LogbookGroup[] {
  const map = new Map<string, JournalEntry[]>();
  for (const e of entries) map.set(e.garageNumber, [...(map.get(e.garageNumber) ?? []), e]);
  const groups = [...map].map(([garageNumber, list]) => {
    const sorted = [...list].sort((a, b) => b.dateOfSighting.localeCompare(a.dateOfSighting));
    return { garageNumber, entries: sorted, latest: sorted[0]?.dateOfSighting ?? "", earliest: sorted[sorted.length - 1]?.dateOfSighting ?? "" };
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
