import type { JournalEntry } from "./types";
import { canKeepOpen, normalizeRideTime } from "./store.ts";

type Ride = Omit<JournalEntry, "id">;

/** Transfers use the next boarding time. A different date needs an explicit exit day. */
export function canTransfer(previous: Ride, next: Ride): boolean {
  const start = normalizeRideTime(previous.timeOfSighting ?? "");
  const end = normalizeRideTime(next.timeOfSighting ?? "");
  return Boolean(previous.isOpen && next.isOpen && canKeepOpen(previous) && canKeepOpen(next) &&
    start && end && previous.dateOfSighting === next.dateOfSighting && start <= end);
}
