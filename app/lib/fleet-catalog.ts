export type FleetModel = {
  mode: string; operatorId: string; name: string; size: string; status: string; source: string;
};
export type FleetVehicle = {
  mode: string; operatorId: string; vehicleId: string; model: string; size: string; aliases: string[];
};
export type FleetCatalog = {
  schemaVersion: number; networkId: string; version: string; sizes: string[];
  models: FleetModel[]; vehicles: FleetVehicle[];
};

const modes = ["bus", "minibus", "electric_bus", "trolleybus", "tram", "bg_voz"];
const text = (s: unknown, limit: number) => typeof s === "string" && s.length <= limit && s === s.trim() && !/\p{Cc}/u.test(s);
const fold = (s: string) => s.trim().toUpperCase();

export function validateFleet(raw: unknown, city: string): FleetCatalog {
  const c = raw as FleetCatalog;
  if (!["novi_sad","belgrade"].includes(city) || c?.networkId !== city || c.schemaVersion !== 1 ||
      !text(c.version,100) || !c.version || !Array.isArray(c.sizes) || !c.sizes.length || c.sizes.length > 100 ||
      c.sizes.some(s => !text(s,50) || !s) || new Set(c.sizes.map(fold)).size !== c.sizes.length ||
      !Array.isArray(c.models) || !c.models.length || c.models.length > 5000 ||
      !Array.isArray(c.vehicles) || c.vehicles.length > 50000) throw new Error("Invalid fleet catalog");
  const valid = (v: FleetModel | FleetVehicle) => v && modes.includes(v.mode) &&
    (city === "belgrade" || v.mode === "bus") && text(v.operatorId,100) && (!v.size ? v.size === "" : c.sizes.includes(v.size));
  for (const m of c.models) {
    if (!valid(m) || !text(m.name,200) || !m.name || !["preset","documented","historical"].includes(m.status) ||
        !text(m.source,2048) || (m.source && !m.source.startsWith("https://"))) throw new Error("Invalid fleet model");
  }
  const seen = new Set<string>();
  for (const v of c.vehicles) {
    if (!valid(v) || !text(v.model,200) || !v.model || !Array.isArray(v.aliases)) throw new Error("Invalid fleet vehicle");
    for (const id of [v.vehicleId, ...v.aliases]) {
      if (!text(id,50) || !id) throw new Error("Invalid fleet number");
      const key = JSON.stringify([v.mode,fold(v.operatorId),fold(id)]);
      if (seen.has(key)) throw new Error("Duplicate fleet number");
      seen.add(key);
    }
  }
  return c;
}

export function fleetVehicle(c: FleetCatalog, mode: string, number: string, operator = "") {
  const id = fold(number);
  if (!id) return;
  const matches = c.vehicles.filter(v => v.mode === mode && (!operator.trim() || fold(v.operatorId) === fold(operator))
    && [v.vehicleId,...v.aliases].some(value => fold(value) === id));
  if (matches.length === 1) return matches[0];
}

export function modelSize(c: FleetCatalog, mode: string, name: string, operator = "") {
  const found = c.models.filter(m => m.mode === mode && fold(m.name) === fold(name) &&
    (!operator.trim() || !m.operatorId || fold(m.operatorId) === fold(operator)));
  const sizes = new Set(found.map(m => m.size));
  return sizes.size === 1 ? found[0].size : "";
}

export function modelOptions(c: FleetCatalog, mode: string, personal: string[]) {
  const choices = new Map<string,string>();
  for (const name of [...c.models.filter(m => m.mode === mode).map(m => m.name), ...personal]) {
    if (name.trim() && !choices.has(fold(name))) choices.set(fold(name),name.trim());
  }
  return [...choices.values()];
}

const cacheKey = (city:string) => "buslogger:fleet:v1:" + city;
export function cachedFleet(city:string) {
  try { return validateFleet(JSON.parse(localStorage.getItem(cacheKey(city)) || "null"), city); }
  catch { return null; }
}

export async function refreshFleet(city:string, signal:AbortSignal) {
  const response = await fetch("/api/pocketbase/api/findmybus/networks/" + city + "/fleet", {
    cache: "no-store", credentials: "omit", signal,
  });
  if (!response.ok) throw new Error("Fleet unavailable");
  const catalog = validateFleet(await response.json(), city);
  signal.throwIfAborted();
  try { localStorage.setItem(cacheKey(city), JSON.stringify(catalog)); } catch { /* Storage can be full. */ }
  return catalog;
}

type Attributes = { busModel: string; busSize: string };
type SuggestionInput = {
  catalog: FleetCatalog; mode: string; operatorId: string; personal: string[];
  record?: FleetVehicle; history: Attributes; entry?: Attributes;
  model?: string; size?: string; guide?: Partial<Attributes>;
};

/** Keep the two overrides independent. Empty strings explicitly clear a field. */
export function vehicleSuggestions({catalog, mode, operatorId, personal, record, history, entry, model, size, guide}: SuggestionInput) {
  const rail = mode === "bg_voz";
  const railDefault = rail ? catalog.models.find(m => m.mode === mode)?.name || "RVR 412/416" : "";
  const automaticModel = history.busModel || record?.model || railDefault;
  const busModel = model ?? automaticModel;
  const isPersonal = personal.some(m => fold(m) === fold(busModel));
  const modelSource = model !== undefined ?
    entry && model === entry.busModel ? "Saved entry" :
    isPersonal ? "Personal model" : guide?.busModel === model ? "City guide" : "Manual choice"
    : history.busModel ? "Logbook" : record ? "Fleet match · " + [record.operatorId,record.vehicleId].filter(Boolean).join(" ")
    : rail ? "Rail default" : "";
  const fromHistory = !!history.busSize && (model === undefined || (!!history.busModel && fold(history.busModel) === fold(busModel)));
  const catalogSize = modelSize(catalog,mode,busModel,operatorId) ||
    (guide?.busModel === busModel ? guide?.busSize : "") ||
    (record?.model === busModel ? record.size : "");
  const automaticSize = fromHistory ? history.busSize : catalogSize;
  const busSize = size ?? automaticSize;
  const sizeSource = size !== undefined ? entry && size === entry.busSize ? "Saved entry" : "Manual choice"
    : fromHistory ? "Logbook" : catalogSize ? "Fleet catalog" : "";
  return { busModel, busSize, modelSource, sizeSource, automaticModel, automaticSize };
}
