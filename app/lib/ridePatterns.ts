import { buildRidePeriods, dayNumber, isoFromDay, todayIso, weekdayOf, WEEKDAYS } from "./analytics.ts";
import type { JournalEntry } from "./types";

export const periods = {
  week: "This week", last7: "Last 7 days", month: "This month", year: "This year",
  all: "All time", last30: "Last 30 days", last90: "Last 90 days", last365: "Last 12 months",
};
export type StatsPeriod = keyof typeof periods;

export function periodEntries(entries: JournalEntry[], period: StatsPeriod, today = todayIso()) {
  const end = dayNumber(today)!;
  const start = period === "all" ? "" : period === "week" ? isoFromDay(end - WEEKDAYS.indexOf(weekdayOf(end)))
    : period === "month" ? today.slice(0, 7) + "-01" : period === "year" ? today.slice(0, 4) + "-01-01"
    : isoFromDay(end - Number(period.slice(4)) + 1);
  return entries.filter(entry => {
    const date = entry.dateOfSighting.trim();
    return date.length === 10 && date >= start && date <= today && dayNumber(date) !== null;
  });
}

// Restrict the expensive ranking and median calculation to the selected entries.
export function ridePatterns(entries: JournalEntry[], today = todayIso()) {
  const rides = entries.filter(e => e.entryKind === "ride");
  const months = new Map<string, number>();
  const weekdays = WEEKDAYS.map(label => ({ label, value: 0 }));
  for (const ride of rides) {
    const day = dayNumber(ride.dateOfSighting);
    if (day === null) continue;
    weekdays[WEEKDAYS.indexOf(weekdayOf(day))].value++;
    const month = ride.dateOfSighting.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + 1);
  }
  const monthly = Array.from(months, ([label, value]) => ({ label, value })).sort((a,b) => a.label.localeCompare(b.label));
  const totals = buildRidePeriods(rides, today).periods[3];
  return { weekdays, monthly, totals };
}
