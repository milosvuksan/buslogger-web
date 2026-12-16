import type { RideStationSelection } from "./types";

export type CatalogStation = { coordinates?: [number, number] | null; id: string; name: string; searchText: string; cityName?: string | null; stopCode?: string | null; platformLabel?: string | null; identityPrecision: string };
export type CatalogRoute = { groupIds?: string[]; groups?: string[]; mode?: string; id: string; displayNumber: string; name: string; variantIds: string[] };
type CatalogVariant = { id: string; routeId: string; directionId?: string | null; stops: { stationId: string; sequence: number }[] };
export type TransitCatalog = { networkId?: string; schemaVersion: number; version: string; stations: CatalogStation[]; routes: CatalogRoute[]; routeVariants: CatalogVariant[] };

export function stationSearchText(value: string) {
  const cyrillic = [..."абвгдђежзијклљмнњопрстћуфхцчџш"];
  const latin = ["a","b","v","g","d","dj","e","z","z","i","j","k","l","lj","m","n","nj","o","p","r","s","t","c","u","f","h","c","c","dz","s"];
  return [...value.toLowerCase()].map((char) => { const i = cyrillic.indexOf(char); return i < 0 ? char === "đ" ? "dj" : char : latin[i]; }).join("")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export function validateCatalog(value: unknown): TransitCatalog {
  const c = value as TransitCatalog;
  if (c?.schemaVersion !== 1 || typeof c.version !== "string" || !c.version || !Array.isArray(c.stations) || !c.stations.length || !Array.isArray(c.routes) || !Array.isArray(c.routeVariants)) throw new Error("Unsupported station catalog.");
  const ids = new Set(c.stations.map((s) => s.id));
  const routes = new Map(c.routes.map((r) => [r.id, r]));
  const variants = new Map(c.routeVariants.map((v) => [v.id, v]));
  if (ids.size !== c.stations.length || routes.size !== c.routes.length || variants.size !== c.routeVariants.length || c.stations.some((s) => !s.id || !s.name || typeof s.searchText !== "string") || c.routes.some((r) => !r.id || !Array.isArray(r.variantIds) || r.variantIds.some((id) => variants.get(id)?.routeId !== r.id)) || c.routeVariants.some((v) => !v.id || !routes.has(v.routeId) || !Array.isArray(v.stops) || v.stops.some((s, i) => s.sequence !== i || !ids.has(s.stationId)))) throw new Error("Invalid station catalog references.");
  const bg = c.networkId === "belgrade";
  if (c.networkId && !bg && c.networkId !== "novi_sad") throw new Error("Unknown catalog network.");
  if (c.stations.some(s => s.id.startsWith("belgrade:") !== bg) ||
      c.routes.some(r => r.id.startsWith("belgrade:") !== bg) ||
      c.routeVariants.some(v => v.id.startsWith("belgrade:") !== bg || !routes.get(v.routeId)?.variantIds.includes(v.id))) {
    throw new Error("Catalog includes a different network or an unlinked direction.");
  }
  if (bg && (!c.routes.length || !c.routeVariants.length || c.routeVariants.some(v => !v.stops.length))) {
    throw new Error("Incomplete Belgrade station catalog.");
  }
  return c;
}

const CACHE_KEY = "findmybus-transit-catalog-v1";
export function cachedCatalog(): TransitCatalog | null {
  try {
    const value = localStorage.getItem(CACHE_KEY);
    const cached = value && validateCatalog(JSON.parse(value));
    return cached && cached.networkId !== "belgrade" ? cached : null;
  } catch { return null; }
}
const BG_CACHE = "buslogger-catalog-belgrade";
const BG_KEY = "/network-cache/belgrade/stations";
export async function offlineCatalog(networkId:string) {
  if (networkId !== "belgrade") return cachedCatalog();
  try {
    const response = await (await caches.open(BG_CACHE)).match(BG_KEY);
    const item = response && validateCatalog(await response.json());
    return item?.networkId === networkId ? item : null;
  } catch { return null; }
}
export async function bundledCatalog(networkId: string) {
  const response = await fetch(networkId === "belgrade" ? "/network/belgrade/stations.json" : "/network/stations.json");
  if (!response.ok) throw new Error("Station catalog unavailable.");
  const catalog = validateCatalog(await response.json());
  if ((catalog.networkId || "novi_sad") !== networkId) throw new Error("Catalog is for a different network.");
  return catalog;
}

export async function refreshCatalog(networkId = "novi_sad"): Promise<TransitCatalog> {
  const response = await fetch(networkId === "belgrade" ? "/api/pocketbase/api/findmybus/networks/belgrade/catalog" : "/api/pocketbase/api/findmybus/catalog", { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error("Station catalog unavailable.");
  const full = validateCatalog(await response.json());
  if ((full.networkId || "novi_sad") !== networkId) throw new Error("Catalog is for a different network.");
  if (networkId === "belgrade") {
    try { await (await caches.open(BG_CACHE)).put(BG_KEY, Response.json(full)); } catch { /* Bundled copy remains usable. */ }
    return full;
  }
  // Cache selector fields only: geometry/source evidence would crowd out offline journals.
  const catalog: TransitCatalog = {
    schemaVersion: full.schemaVersion, version: full.version,
    stations: full.stations.map(({ id, name, searchText, cityName, stopCode, platformLabel, identityPrecision, coordinates }) => ({ id, name, searchText, cityName, stopCode, platformLabel, identityPrecision, coordinates })),
    routes: full.routes.map(({ id, displayNumber, name, variantIds, groups, groupIds }) => ({ id, displayNumber, name, variantIds,
      groups: groups ?? groupIds?.map(id => id.replace(/^jgsp:group:/, "").replace(/[.*]+$/, "")) })),
    routeVariants: full.routeVariants.map(({ id, routeId, directionId, stops }) => ({ id, routeId, directionId, stops: stops.map(({ stationId, sequence }) => ({ stationId, sequence })) })),
  };
  // A failed or quota-limited cache write does not prevent online selection.
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(catalog)); } catch { /* Retain the previous cache. */ }
  return catalog;
}

function routesForLine(catalog: TransitCatalog, mode: string, line: string) {
  const number = line.trim().toUpperCase();
  const routes = catalog.routes.filter(r => (r.mode ?? "bus") === mode);
  if (!number) return routes;
  const exact = routes.filter(r => r.displayNumber.toUpperCase() === number);
  if (exact.length || catalog.networkId === "belgrade") return exact;
  const grouped = routes.filter(r => r.groups?.some(g => g.toUpperCase() === number));
  if (grouped.length || !/^\d+$/.test(number)) return grouped;
  // Some Novi Sad services (e.g. 20) lack a matching timetable group.
  return routes.filter(r => r.displayNumber.match(/^\d+/)?.[0] === number);
}

function stationSnapshot(station: CatalogStation, catalog: TransitCatalog): RideStationSelection {
  return {
    stationId: station.id, nameSnapshot: station.name, stopCodeSnapshot: station.stopCode ?? null,
    platformSnapshot: station.platformLabel ?? null, catalogVersion: catalog.version,
    routeVariantId: null, directionId: null, sequence: null,
  };
}

/** Use route occurrences for membership, without guessing direction from distance. */
export function closestStations(catalog: TransitCatalog, mode: string, line: string, [lon, lat]: [number, number]) {
  const routes = new Map(routesForLine(catalog, mode, line).map(r => [r.id, r]));
  const lines = new Map<string, Set<string>>();
  for (const variant of catalog.routeVariants) {
    const route = routes.get(variant.routeId);
    if (!route) continue;
    for (const { stationId } of variant.stops) {
      if (!lines.has(stationId)) lines.set(stationId, new Set());
      lines.get(stationId)!.add(route.displayNumber);
    }
  }
  const radians = Math.PI / 180;
  return catalog.stations.flatMap(station => {
    const numbers = lines.get(station.id);
    if (!numbers || !station.coordinates) return [];
    const [x, y] = station.coordinates;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return [];
    const haversine = Math.sin((y - lat) * radians / 2) ** 2 +
      Math.cos(lat * radians) * Math.cos(y * radians) * Math.sin((x - lon) * radians / 2) ** 2;
    const meters = 12_742_000 * Math.asin(Math.sqrt(Math.min(1, haversine)));
    return [{ station, meters, numbers }];
  }).sort((a, b) => a.meters - b.meters).slice(0, 5).map(({ station, meters, numbers }) => ({
    selection: stationSnapshot(station, catalog), meters, lines: [...numbers],
  }));
}

export function stationDirections(catalog: TransitCatalog, mode: string, line: string) {
  const number = line.trim().toUpperCase();
  const bg = catalog.networkId === "belgrade";
  const matching = new Set(routesForLine(catalog, mode, number));
  const byId = new Map(catalog.routeVariants.map(v => [v.id, v]));
  const names = new Map(catalog.stations.map(s => [s.id, s.name]));
  const labels = new Map<string, Set<string>>();
  const options = catalog.routes.filter(r => !r.mode || r.mode === mode).flatMap(r => {
    const matches = !!number && matching.has(r);
    return r.variantIds.map((id, index) => {
      const variant = byId.get(id)!;
      // NS route names are directional. The final scraped visit may be the origin.
      const end = bg && names.get(variant.stops.at(-1)?.stationId ?? "");
      const title = end ? r.displayNumber + " → " + end : r.displayNumber + " · " + r.name;
      const label = r.variantIds.length > 1 ? title + " · " + (index + 1) : title;
      if (matches) for (const {stationId} of variant.stops) {
        if (!labels.has(stationId)) labels.set(stationId, new Set());
        labels.get(stationId)!.add(title);
      }
      return { id, label, matches };
    });
  }).sort((a,b) => Number(b.matches) - Number(a.matches));
  return { options, labels };
}

export function exitAfter(catalog: TransitCatalog, variantId: string, boarding?: RideStationSelection | null) {
  if (catalog.networkId !== "belgrade" || !boarding || boarding.catalogVersion !== catalog.version ||
      boarding.routeVariantId !== variantId || boarding.sequence == null) return null;
  const v = catalog.routeVariants.find(v => v.id === variantId);
  if (!v || boarding.directionId !== v.directionId || v.stops[boarding.sequence]?.stationId !== boarding.stationId ||
      boarding.sequence >= v.stops.length - 1 || !v.stops.every(s => /^belgrade:stop:[0-9]+$/.test(s.stationId)) ||
      catalog.routes.find(r => r.id === v.routeId)?.mode === "bg_voz") return null;
  return boarding.sequence;
}

export function stationChoices(catalog: TransitCatalog, query: string, variantId = "",
                               labels?: Map<string, Set<string>>, after?: number | null) {
  const terms = stationSearchText(query).split(" ").filter(Boolean);
  const stations = new Map(catalog.stations.map((s) => [s.id, s]));
  const variant = catalog.routeVariants.find((v) => v.id === variantId);
  const occurrences = variant ? variant.stops.map((s) => ({ station: stations.get(s.stationId)!, sequence: s.sequence })) : [...catalog.stations].sort((a, b) => a.name.localeCompare(b.name)).map((station) => ({ station, sequence: null }));
  const matches = occurrences.filter(({ station: s }) => { const text = stationSearchText(`${s.searchText} ${s.name} ${s.stopCode || ""} ${s.id} ${s.cityName || ""}`); return terms.every((term) => text.includes(term)); });
  if (variant && after != null) {
    matches.sort((a,b) => Number(b.sequence! > after) - Number(a.sequence! > after));
  } else if (!variant) {
    const code = terms.join(" ");
    const rank = (s: CatalogStation) => code && s.stopCode && stationSearchText(s.stopCode) === code ? 0 : labels?.has(s.id) ? 1 : 2;
    matches.sort((a,b) => rank(a.station) - rank(b.station));
  }
  return matches.map(({ station: s, sequence }) => ({ station: s, selection: {
    ...stationSnapshot(s, catalog), routeVariantId: variant?.id ?? null, directionId: variant?.directionId ?? null, sequence,
  } satisfies RideStationSelection }));
}

export function stationLabel(value: RideStationSelection) { return [value.nameSnapshot, value.platformSnapshot, value.stopCodeSnapshot].filter(Boolean).join(" · "); }
export function stationSummary(ride: { entryKind?: string; boardingStation?: RideStationSelection | null; exitStation?: RideStationSelection | null }) {
  const { boardingStation: board, exitStation: exit } = ride;
  return board && exit ? `${stationLabel(board)} → ${stationLabel(exit)}` : board ? `${ride.entryKind === "sighting" ? "Seen" : "Boarded"} at ${stationLabel(board)}` : exit ? `Exited at ${stationLabel(exit)}` : "";
}
