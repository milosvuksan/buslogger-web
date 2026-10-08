// Same wording as the app's ConflictView (shared/.../cloud/CloudModels.kt).
import type { SyncConflict } from "./types";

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
    return [text(payload, "lineNumber") && `line ${text(payload, "lineNumber")}`, text(payload, "busModel"), text(payload, "busSize"), text(payload, "dateOfSighting")]
      .filter(Boolean).join(" · ") || "no details";
  }
  if (type === "journal") return text(payload, "name") || "Untitled";
  return "default collection, lines and models";
}

export function describeConflict(conflict: SyncConflict): ConflictView {
  const local = conflict.localPayload ?? {};
  const cloud = conflict.cloudPayload ?? {};
  const localDeleted = !!text(local, "deletedAt");
  const cloudMissing = Object.keys(cloud).length === 0;
  const cloudDeleted = !!text(cloud, "deletedAt");
  const source = cloudMissing ? local : cloud;
  const noun = conflict.entityType === "entry" ? "ride" : conflict.entityType === "journal" ? "collection" : "settings";
  const title = conflict.entityType === "entry" ? `Ride · bus ${text(source, "garageNumber") || text(local, "garageNumber") || "?"}`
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
