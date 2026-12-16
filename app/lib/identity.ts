import type { JournalEntry } from "./types";
import { lookup, modeLabel } from "./fleet.js";

export const NS = "novi_sad", BG = "belgrade";
export const cityName = (id: string) => id === BG ? "Belgrade" : "Novi Sad";
export type Vehicle = Pick<JournalEntry, "networkId" | "mode" | "operatorId" | "garageNumber" | "vehicleId">;

export function vehicleKey(e: Vehicle) {
  const garage = e.garageNumber?.trim();
  if (!garage || e.networkId !== BG) return garage || "";
  const mode = e.mode || "bus";
  const record = lookup(mode, garage, e.operatorId);
  return ["BG", modeLabel(mode), record?.operatorId || e.operatorId?.trim(),
    e.vehicleId || record?.vehicleId || garage.toUpperCase()].filter(Boolean).join(" · ");
}

export function vehicleLabel(e: Vehicle & {lineNumber?:string}) {
  const key = vehicleKey(e);
  if (key) return key;
  const line = e.lineNumber?.trim();
  if (e.mode === "bg_voz") return "BG · BG Voz" + (line ? " · " + line.replace(/^BG Voz\s+/i, "") : "");
  const prefix = e.networkId === BG ? "BG · " + modeLabel(e.mode || "bus") + " · " : "";
  return prefix + (line ? "Line " + line : "Unnumbered");
}

/** Line-only entries are individual logs. Keep existing unmarked train deep links valid. */
export function groupKey(e: Vehicle & { id: string }) {
  return vehicleKey(e) || (e.mode === "bg_voz" ? "BG · BG Voz · Entry " : "entry:") + e.id;
}

export function lineKey(e: JournalEntry) {
  const line = e.lineNumber?.trim();
  return line && e.networkId === BG ? "BG · " + modeLabel(e.mode || "bus") + " · " + line.toUpperCase() : line || "";
}
