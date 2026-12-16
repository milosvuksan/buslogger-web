import type { FleetModel } from "./fleet-catalog.ts";
import type { CatalogRoute } from "./transit.ts";

export type GuideTarget =
  | { kind: "line"; routeId: string; variantId?: string }
  | { kind: "model"; mode: string; operatorId: string; name: string }
  | { kind: "models" };

export type GuideReturn = {
  query: string; mode: string; limit: number; expanded: Record<string,string>;
  focusLine: string; scrollTop: number;
};

// Only catalog identifiers enter the fragment. Omit source, size, private presets,
// typed searches and account-specific state. Variant changes can fall back to the route.
export function lineLink(city: string, line: CatalogRoute, direction: string) {
  const ids = [city, "line", line.id];
  if (line.variantIds.includes(direction)) ids.push(direction);
  return "#/cities/" + ids.map(encodeURIComponent).join("/");
}

export function modelLink(city: string, model: FleetModel) {
  if (model.status !== "documented" && model.status !== "historical") return "";
  return "#/cities/" + [city, "model", model.mode, model.operatorId, model.name].map(encodeURIComponent).join("/");
}

export function guideTarget(parts: string[]): GuideTarget | undefined {
  const [kind, primary, secondary, name] = parts;
  if (kind === "models" && parts.length === 1) return { kind };
  if (kind === "line" && primary && parts.length <= 3) return { kind, routeId:primary, variantId:secondary };
  if (kind === "model" && primary && name && parts.length === 4) return { kind, mode:primary, operatorId:secondary, name };
}

export function guideAddress(location: Pick<Location, "origin" | "pathname">, hash: string) {
  return location.origin + location.pathname + hash;
}
