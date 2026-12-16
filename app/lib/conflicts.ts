// Same wording as the app's ConflictView (shared/.../cloud/CloudModels.kt).
import type { SyncConflict } from "./types";
import { preferences } from "./networks.ts";

export type ConflictView = {
  id: string;
  title: string;
  detail: string;
  localSummary: string;
  cloudSummary: string;
  localDeleted: boolean;
  cloudDeleted: boolean;
  canDelete: boolean;
};

const text = (payload: Record<string, unknown>, key: string) => (typeof payload[key] === "string" ? (payload[key] as string) : "");

function summarize(type: string, payload: Record<string, unknown>, deleted: boolean): string {
  if (deleted) return "deleted";
  if (type === "entry") {
    return [payload.networkId === "belgrade" && "Belgrade", text(payload, "mode"), text(payload, "operatorId"), text(payload, "serviceNumber"), text(payload, "entryKind"), text(payload, "lineNumber") && `line ${text(payload, "lineNumber")}`, text(payload, "busModel"), text(payload, "busSize"), text(payload, "dateOfSighting"),
      payload.isOpen === true && "open log",
      text(payload, "timeOfSighting") && `boarded ${text(payload, "timeOfSighting")}`,
      text(payload, "exitTime") && `exited ${text(payload, "exitTime")}${payload.exitNextDay === true ? " next day" : ""}`,
      stationDifference(payload, "boardingStation", "boarded at"), stationDifference(payload, "exitStation", "exited at")]
      .filter(Boolean).join(" · ") || "no details";
  }
  if (type === "journal") return text(payload, "name") || "Untitled";
  return "Log details · " + preferences(text(payload, "networkPreferences")).logDetail + " · networks, default collection, lines and models";
}

export function describeConflict(conflict: SyncConflict): ConflictView {
  const local = conflict.localPayload ?? {};
  const cloud = conflict.cloudPayload ?? {};
  const localDeleted = !!text(local, "deletedAt");
  const cloudMissing = Object.keys(cloud).length === 0;
  const cloudDeleted = !!text(cloud, "deletedAt");
  const source = cloudMissing ? local : cloud;
  const noun = conflict.entityType === "entry" ? "ride" : conflict.entityType === "journal" ? "collection" : "settings";
  const line = text(source, "lineNumber") || text(local, "lineNumber");
  const item = text(source, "garageNumber") ? "bus " + text(source, "garageNumber") : line ? "Line " + line : "BG Voz";
  const title = conflict.entityType === "entry" ? `Ride · ${item}`
    : conflict.entityType === "journal" ? `Collection · ${text(source, "name") || text(local, "name") || "Untitled"}` : "Settings";
  const detail = localDeleted && cloudDeleted ? `This ${noun} was deleted on this device and in the cloud.`
    : localDeleted ? `You deleted this ${noun} here, but it was changed on another device.`
    : cloudDeleted ? `You changed this ${noun} here, but it was deleted on another device.`
    : cloudMissing ? `This ${noun} no longer exists in the cloud.`
    : `This ${noun} was changed here and on another device.`;
  return {
    id: conflict.id, title, detail,
    localSummary: summarize(conflict.entityType, local, localDeleted),
    cloudSummary: cloudMissing ? "missing" : summarize(conflict.entityType, cloud, cloudDeleted),
    localDeleted, cloudDeleted: cloudDeleted || cloudMissing, canDelete: conflict.entityType !== "settings",
  };
}


function stationDifference(payload: Record<string, unknown>, key: string, label: string): string {
  if (!(key in payload)) return ""; // An older client did not edit this endpoint.
  const station = payload[key];
  if (!station || typeof station !== "object") return `${label} unknown`;
  const s = station as Record<string, unknown>;
  return `${label} ${text(s, "nameSnapshot")} [${text(s, "stationId")}]` +
    (typeof s.sequence === "number" ? ` · ${text(s, "routeVariantId")} · stop ${s.sequence + 1}` : "");
}
