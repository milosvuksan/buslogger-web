import type { Journal, LineOption } from "./types";
import { BG, NS } from "./identity.ts";
import { fleet } from "./fleet.js";

export type LogDetail = "minimum" | "recommended" | "detailed";
export type NetworkPreferences = {
  logDetail: LogDetail;
  enabled: string[];
  defaultNetwork: string;
  preferredMode: string;
  defaults: Record<string, string>;
  lines: LineOption[];
  models: string[];
};
export const modes = Object.entries(fleet.modes);
export const initial: NetworkPreferences = { logDetail: "recommended", enabled: [NS], defaultNetwork: NS, preferredMode: "bus", defaults: {}, lines: [], models: [] };

export function preferences(raw?: string): NetworkPreferences {
  if (!raw) return initial;
  try {
    const p = { ...initial, ...JSON.parse(raw) } as NetworkPreferences;
    const enabled = [NS,BG].filter(n => Array.isArray(p.enabled) && p.enabled.includes(n));
    if (!enabled.length) return initial;
    return {
      ...p, enabled, defaultNetwork: enabled.includes(p.defaultNetwork) ? p.defaultNetwork : enabled[0],
      logDetail: p.logDetail === "minimum" || p.logDetail === "detailed" ? p.logDetail : "recommended",
      preferredMode: modes.some(([m]) => p.preferredMode === m) ? p.preferredMode : "bus",
      defaults: Object.fromEntries(Object.entries(p.defaults ?? {}).filter(([,value]) => typeof value === "string")),
      lines: Array.isArray(p.lines) ? p.lines.filter(l => typeof l?.number === "string" && typeof l.title === "string") : [],
      models: Array.isArray(p.models) ? p.models.filter(m => typeof m === "string") : [],
    };
  } catch { return initial; }
}

function additions<T>(saved: T[], incoming: T[], key: (item: T) => string) {
  const seen = new Set(saved.map(key));
  return incoming.filter(item => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// Registration seeds only the detail level. Established accounts keep their
// city visibility and defaults while adding any new personal presets.
export function mergeNetworkPreferences(account?: string, guest?: string) {
  if (!account) return guest;
  if (!guest) return account;
  try {
    const saved = JSON.parse(account) as Partial<NetworkPreferences>;
    if (Object.keys(saved).length === 1 && saved.logDetail) {
      return JSON.stringify({...JSON.parse(guest),logDetail:saved.logDetail});
    }
    const incoming = preferences(guest);
    const fold = (value:string) => value.trim().toUpperCase();
    const models = additions(saved.models ?? [], incoming.models, fold);
    const lines = additions(saved.lines ?? [], incoming.lines, l => JSON.stringify([fold(l.number), fold(l.title)]));
    if (models.length) saved.models = [...(saved.models ?? []), ...models];
    if (lines.length) saved.lines = [...(saved.lines ?? []), ...lines];
    if (models.length || lines.length) return JSON.stringify(saved);
  } catch { /* Keep the account snapshot intact. */ }
  return account;
}

/** Views only. All actions still use the complete account snapshot. */
export function visibleJournals(journals: Journal[], cities: string[], mode: string) {
  return journals.filter(j => !j.networkId || cities.includes(j.networkId)).map(j => ({
    ...j, entries: j.entries.filter(e => cities.includes(e.networkId || NS) && (!mode || mode === (e.mode || "bus")))
  }));
}
