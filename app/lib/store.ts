import { vehicleKey, NS, BG, type Vehicle } from "./identity.ts";
import { mergeNetworkPreferences } from "./networks.ts";
// Browser port of the app's OfflineJournalStore + JournalMerge: journals live locally per namespace
// ("guest" or "account:<id>"), edits are diffed into queued sync mutations, and server changes are
// applied by revision. The web works fully offline/signed out, exactly like the mobile apps.
import type { EntryKind, Journal, JournalEntry, LineOption, RideStationSelection, Settings, SyncChange, SyncConflict, SyncMutation, SyncResponse } from "./types";

type JournalRow = { networkId?: string; id: string; name: string; revision: number; deletedAt: string | null };
type EntryRow = JournalEntry & { journalId: string; revision: number; deletedAt: string | null };
type SettingsRow = Settings & { revision: number };
type PendingMutation = SyncMutation & { createdAt: number };

type NamespaceData = {
  journals: Record<string, JournalRow>;
  entries: Record<string, EntryRow>;
  settings: SettingsRow | null;
  pending: PendingMutation[];
  conflicts: Record<string, SyncConflict>;
  cursor: number;
  lastSyncedAt: string | null;
  lastError: string | null;
};

export const GUEST = "guest";
export const accountNamespace = (id: string) => `account:${id}`;

const KEY_PREFIX = "buslogger:data:";
const empty = (): NamespaceData => ({ journals: {}, entries: {}, settings: null, pending: [], conflicts: {}, cursor: 0, lastSyncedAt: null, lastError: null });

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const str = (value: unknown) => (typeof value === "string" ? value : value == null ? "" : String(value));

function entryPayload(journalId: string, entry: JournalEntry, previous?: JournalEntry) {
  const fields = rideFields(entry);
  // Only the transition from confirmed to unconfirmed requires sending false.
  // Otherwise older servers can still accept ordinary, same-day edits.
  if (fields.isOpen === false && !previous?.isOpen) delete fields.isOpen;
  if (fields.exitNextDay === false && !previous?.exitNextDay) delete fields.exitNextDay;
  return {
    id: entry.id, journalId, garageNumber: entry.garageNumber, lineNumber: entry.lineNumber, lineTitle: entry.lineTitle,
    busModel: entry.busModel, busSize: entry.busSize, dateOfSighting: entry.dateOfSighting,
    ...fields,
  };
}

class JournalStore {
  private cache = new Map<string, NamespaceData>();
  private volatile = new Set<string>();
  private listeners = new Set<() => void>();
  private version = 0;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => {
        if (event.key === null) { this.cache.clear(); this.volatile.clear(); this.emit(); }
        if (event.key?.startsWith(KEY_PREFIX)) {
          const ns = event.key.slice(KEY_PREFIX.length);
          if (!this.volatile.has(ns) || event.newValue === null) {
            this.cache.delete(ns);
            this.volatile.delete(ns);
            this.emit();
          }
        }
      });
    }
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getVersion = () => this.version;
  private emit() { this.version++; this.listeners.forEach((listener) => listener()); }

  /** Reread storage inside the lock. Another tab's storage event can arrive after we start an edit. */
  async exclusive<T>(ns: string, edit: () => T): Promise<T> {
    const run = () => {
      for (const key of [ns, GUEST]) if (!this.volatile.has(key)) this.cache.delete(key);
      return edit();
    };
    if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request("buslogger:journal-write", run);
    // Older browsers still reread the latest persisted data before every operation.
    return run();
  }

  private read(ns: string): NamespaceData {
    const cached = this.cache.get(ns);
    if (cached) return cached;
    let data = empty();
    try { const raw = localStorage.getItem(KEY_PREFIX + ns); if (raw) data = { ...data, ...JSON.parse(raw) }; } catch { /* corrupt or unavailable storage: start empty */ }
    this.cache.set(ns, data);
    return data;
  }

  storageWarning(ns: string): string | null {
    return this.volatile.has(ns) ? "Browser storage is full or unavailable. Recent changes may be lost when you close this tab. Export your collections before leaving." : null;
  }

  private write(ns: string, data: NamespaceData, requireStorage = false) {
    try {
      localStorage.setItem(KEY_PREFIX + ns, JSON.stringify(data));
      this.volatile.delete(ns);
    } catch {
      if (requireStorage) throw new Error("Could not save signed-out rides to this account. Free up browser storage and sync again. Your signed-out log is unchanged.");
      this.volatile.add(ns);
    }
    this.cache.set(ns, data);
    this.emit();
  }

  private mutate(ns: string, change: (data: NamespaceData) => void, requireStorage = false) {
    const data = structuredClone(this.read(ns));
    change(data);
    this.write(ns, data, requireStorage);
  }

  entryRevision(ns: string, id: string): number { return this.read(ns).entries[id]?.revision ?? 0; }

  loadJournals(ns: string): Journal[] { return journalsFrom(this.read(ns)); }

  /** Saves the whole journal list, queueing a mutation for every created, changed or removed row. */
  replaceJournals(ns: string, journals: Journal[], queue: boolean, baseRevisions: Record<string, number> = {}) {
    this.mutate(ns, (data) => this.replaceInto(data, journals, queue, baseRevisions));
  }

  private replaceInto(data: NamespaceData, journals: Journal[], queue: boolean, baseRevisions: Record<string, number> = {}) {
    const oldJournals = Object.fromEntries(Object.values(data.journals).filter((j) => !j.deletedAt).map((j) => [j.id, j]));
    const oldEntries = Object.fromEntries(Object.values(data.entries).filter((e) => !e.deletedAt).map((e) => [e.id, e]));
    const incomingJournals = new Set(journals.map((j) => j.id));
    const incomingEntries = new Set(journals.flatMap((j) => j.entries.map((e) => e.id)));
    const enqueue = (entityType: SyncMutation["entityType"], entityId: string, operation: SyncMutation["operation"], baseRevision: number, payload: Record<string, unknown>) => {
      if (queue) data.pending.push({ mutationId: newId(), entityType, entityId, operation, baseRevision, payload, createdAt: Date.now() + data.pending.length / 1000 });
    };

    for (const journal of journals) {
      const old = oldJournals[journal.id] ?? data.journals[journal.id];
      const revision = old?.revision ?? 0;
      data.journals[journal.id] = { id: journal.id, name: journal.name, ...restriction(journal.networkId), revision, deletedAt: null };
      if (!oldJournals[journal.id] || old.name !== journal.name || (old.networkId || "") !== (journal.networkId || "")) enqueue("journal", journal.id, "upsert", revision, { id: journal.id, name: journal.name, ...restriction(journal.networkId) });
      for (const entry of journal.entries) {
        if (journal.networkId && (entry.networkId || NS) !== journal.networkId) throw new Error("Choose a collection that allows this city.");
        const previous = oldEntries[entry.id] ?? data.entries[entry.id];
        const entryRevision = previous?.revision ?? 0;
        const changed = !oldEntries[entry.id] || previous.journalId !== journal.id || previous.garageNumber !== entry.garageNumber ||
          previous.lineNumber !== entry.lineNumber || previous.lineTitle !== entry.lineTitle || previous.busModel !== entry.busModel ||
          previous.busSize !== entry.busSize || previous.dateOfSighting !== entry.dateOfSighting ||
          JSON.stringify(rideFields(previous)) !== JSON.stringify(rideFields(entry));
        data.entries[entry.id] = { ...entry, ...rideFields(entry), journalId: journal.id, revision: entryRevision, deletedAt: null };
        if (changed) enqueue("entry", entry.id, "upsert", baseRevisions[entry.id] ?? entryRevision, entryPayload(journal.id, entry, previous));
      }
    }
    const now = new Date().toISOString();
    for (const [id, old] of Object.entries(oldEntries)) if (!incomingEntries.has(id)) {
      data.entries[id] = { ...old, deletedAt: now };
      enqueue("entry", id, "delete", old.revision, entryPayload(old.journalId, old));
    }
    for (const [id, old] of Object.entries(oldJournals)) if (!incomingJournals.has(id)) {
      data.journals[id] = { ...old, deletedAt: now };
      enqueue("journal", id, "delete", old.revision, { id, name: old.name });
    }
  }

  loadSettings(ns: string): SettingsRow | null { return this.read(ns).settings; }

  saveSettings(ns: string, value: Settings, queue: boolean) {
    this.mutate(ns, (data) => this.saveSettingsInto(data, value, queue));
  }

  private saveSettingsInto(data: NamespaceData, value: Settings, queue: boolean) {
    const old = data.settings;
    data.settings = { ...value, revision: old?.revision ?? 0 };
    const changed = !old || old.networkPreferences !== value.networkPreferences || old.defaultJournalId !== value.defaultJournalId ||
      JSON.stringify(old.lineOptions) !== JSON.stringify(value.lineOptions) || JSON.stringify(old.busModels) !== JSON.stringify(value.busModels);
    if (queue && changed) {
      data.pending.push({
        mutationId: newId(), entityType: "settings", entityId: "settings", operation: "upsert", baseRevision: old?.revision ?? 0,
        payload: { ...(value.defaultJournalId ? { defaultJournalId: value.defaultJournalId } : {}), networkPreferences: value.networkPreferences, lineOptions: value.lineOptions, busModels: value.busModels },
        createdAt: Date.now(),
      });
    }
  }

  pendingMutations(ns: string): SyncMutation[] {
    return [...this.read(ns).pending].sort((a, b) => a.createdAt - b.createdAt).map((m) => ({
      mutationId: m.mutationId, entityType: m.entityType, entityId: m.entityId, operation: m.operation, baseRevision: m.baseRevision, payload: m.payload,
    }));
  }

  pendingCount(ns: string): number { return this.read(ns).pending.length; }

  markProcessed(ns: string, ids: string[]) {
    const done = new Set(ids);
    this.mutate(ns, (data) => { data.pending = data.pending.filter((m) => !done.has(m.mutationId)); });
  }

  cursor(ns: string): number { return this.read(ns).cursor; }
  meta(ns: string) { const data = this.read(ns); return { lastSyncedAt: data.lastSyncedAt, lastError: data.lastError }; }

  updateSyncMetadata(ns: string, cursor: number, error: string | null = null) {
    this.mutate(ns, (data) => { data.cursor = cursor; data.lastError = error; if (!error) data.lastSyncedAt = new Date().toISOString(); });
  }

  /** Commit a reply in a single write. A failed snapshot must leave both the queue and local rides intact. */
  commitSyncPage(ns: string, sent: SyncMutation[], response: SyncResponse) {
    if (!response.supportsNetworks && this.hasNetworks(ns)) throw new Error("Server lacks network support. Kept local changes.");
    if (!response || !Number.isSafeInteger(response.cursor) || response.cursor < 0 ||
        typeof response.fullResync !== "boolean" || typeof response.hasMore !== "boolean" ||
        !Array.isArray(response.changes) || !Array.isArray(response.results) || response.results.length !== sent.length ||
        !response.results.every((r) => r && (r.duplicate === true || (typeof r.conflict === "string" && r.conflict.length > 0) ||
          (typeof r.revision === "number" && Number.isSafeInteger(r.revision) && r.revision >= 0)))) {
      throw new Error("Incomplete sync response. Your changes are still queued.");
    }
    const previous = this.read(ns);
    const done = new Set(sent.map((m) => m.mutationId));
    const revisions = new Map<string, number>();
    sent.forEach((m, i) => {
      const result = response.results[i];
      if (typeof result.revision === "number" && !result.conflict) revisions.set(m.entityType + ":" + m.entityId, result.revision);
    });
    this.mutate(ns, (data) => {
      if (response.fullResync) { data.journals = {}; data.entries = {}; data.settings = null; data.conflicts = {}; }
      // Retain flags omitted by a downgraded server, even on a full snapshot.
      for (const change of response.changes) this.applyChange(data, change, previous.entries, response);
      data.pending = data.pending.filter((m) => !done.has(m.mutationId));
      // Changes made during the request, or waiting for the next batch, are still the user's latest edits.
      for (const m of data.pending) {
        const revision = revisions.get(m.entityType + ":" + m.entityId);
        if (revision !== undefined) m.baseRevision = revision;
        const id = m.entityId;
        if (m.entityType === "entry" && previous.entries[id]) {
          const row = previous.entries[id];
          data.entries[id] = { ...row, revision: revision ?? row.revision };
        } else if (m.entityType === "journal" && previous.journals[id]) {
          const row = previous.journals[id];
          data.journals[id] = { ...row, revision: revision ?? row.revision };
        } else if (m.entityType === "settings" && previous.settings) {
          data.settings = { ...previous.settings, revision: revision ?? previous.settings.revision };
        }
      }
      data.cursor = response.cursor;
      data.lastError = null;
      data.lastSyncedAt = new Date().toISOString();
    });
  }

  applyChanges(ns: string, changes: SyncChange[]) {
    if (!changes.length) return;
    this.mutate(ns, (data) => { for (const change of changes) this.applyChange(data, change); });
  }

  private applyChange(data: NamespaceData, change: SyncChange, previous?: NamespaceData["entries"], server?: SyncResponse) {
    const p = change.payload;
    if (!p || typeof p !== "object" || Array.isArray(p) || typeof change.entityId !== "string" ||
        !change.entityId || !Number.isSafeInteger(change.revision) || change.revision < 0 ||
        !["journal", "entry", "settings", "conflict"].includes(change.entityType)) {
      throw new Error("Invalid sync change. Your local data is unchanged.");
    }
    const deletedAt = str(p.deletedAt) || null;
    if (change.entityType === "journal") {
      data.journals[change.entityId] = { id: change.entityId, ...restriction(p.networkId), name: str(p.name) || "Untitled journal", revision: change.revision, deletedAt };
    } else if (change.entityType === "entry") {
      const journalId = str(p.journalId);
      if (!journalId) throw new Error("A synced ride is missing its collection.");
      const fields = rideFields(p);
      if (previous) {
        const old = data.entries[change.entityId] ?? previous[change.entityId];
        if (!server?.supportsExitNextDay && fields.exitNextDay === undefined && old?.exitNextDay) fields.exitNextDay = true;
        if (!server?.supportsOpenLogs && fields.isOpen === undefined && old?.isOpen && canKeepOpen(fields)) fields.isOpen = true;
      }
      data.entries[change.entityId] = {
        id: change.entityId, journalId, garageNumber: str(p.garageNumber), lineNumber: str(p.lineNumber), lineTitle: str(p.lineTitle),
        busModel: str(p.busModel), busSize: str(p.busSize), dateOfSighting: str(p.dateOfSighting), ...fields, revision: change.revision, deletedAt,
      };
    } else if (change.entityType === "settings") {
      data.settings = {
        networkPreferences: str(p.networkPreferences),
        defaultJournalId: str(p.defaultJournalId) || null,
        lineOptions: Array.isArray(p.lineOptions) ? (p.lineOptions as LineOption[]) : [],
        busModels: Array.isArray(p.busModels) ? (p.busModels as string[]) : [],
        revision: change.revision,
      };
    } else if (change.entityType === "conflict") {
      const conflict: SyncConflict = {
        id: str(p.id) || change.entityId, entityType: str(p.entityType) || "journal", entityId: str(p.entityId),
        baseRevision: Number(p.baseRevision ?? 0), localPayload: (p.localPayload as Record<string, unknown>) ?? {},
        cloudPayload: (p.cloudPayload as Record<string, unknown>) ?? {}, sourceDeviceId: str(p.sourceDeviceId), status: str(p.status) || "pending",
      };
      if (conflict.status === "pending") data.conflicts[conflict.id] = conflict; else delete data.conflicts[conflict.id];
    }
  }

  conflicts(ns: string): SyncConflict[] { return Object.values(this.read(ns).conflicts).sort((a, b) => a.id.localeCompare(b.id)); }

  markConflictResolved(ns: string, id: string) { this.mutate(ns, (data) => { delete data.conflicts[id]; }); }

  hasStationSelections(ns: string): boolean {
    const data = this.read(ns);
    return Object.values(data.entries).some((e) => !e.deletedAt && (e.boardingStation || e.exitStation)) ||
      data.pending.some((m) => m.payload.boardingStation || m.payload.exitStation);
  }

  hasNetworks(ns: string) {
    const data = this.read(ns);
    return !!data.settings?.networkPreferences || Object.values(data.journals).some(j => j.networkId) ||
      Object.values(data.entries).some(e => e.networkId === BG) || data.pending.some(m => m.payload.networkId || m.payload.networkPreferences);
  }

  hasData(ns: string): boolean { const data = this.read(ns); return Object.values(data.journals).some((j) => !j.deletedAt) || data.settings !== null; }

  /** Folds the signed-out logbook into the account (matching collections are combined, never duplicated). */
  mergeNamespace(from: string, to: string) {
    const source = this.loadJournals(from);
    const sourceSettings = this.loadSettings(from);
    this.mutate(to, (data) => {
      const target = journalsFrom(data);
      const deletedJournals = new Set(Object.values(data.journals).filter((j) => j.deletedAt).map((j) => j.id));
      const deletedEntries = new Set(Object.values(data.entries).filter((e) => e.deletedAt).map((e) => e.id));
      this.replaceInto(data, mergeCollections(target, source, deletedJournals, deletedEntries), true);
      if (sourceSettings) {
        const remote = data.settings;
        this.saveSettingsInto(data, remote ? {
          networkPreferences: mergeNetworkPreferences(remote.networkPreferences,sourceSettings.networkPreferences),
          defaultJournalId: remote.defaultJournalId ?? sourceSettings.defaultJournalId,
          lineOptions: dedupeLines([...remote.lineOptions, ...sourceSettings.lineOptions]),
          busModels: [...new Set([...remote.busModels, ...sourceSettings.busModels])],
        } : sourceSettings, true);
      }
    }, true);
    this.deleteNamespace(from);
  }

  deleteNamespace(ns: string) {
    this.cache.delete(ns);
    this.volatile.delete(ns);
    try { localStorage.removeItem(KEY_PREFIX + ns); } catch { /* ignore */ }
    this.emit();
  }
}

function journalsFrom(data: NamespaceData): Journal[] {
  const byJournal = new Map<string, JournalEntry[]>();
  // A stable sort keeps the most recently added untimed log first on a given day.
  const entries = Object.values(data.entries).filter((e) => !e.deletedAt).reverse()
    .sort((a, b) => sightingSortKey(b).localeCompare(sightingSortKey(a)) || (a.timeOfSighting ? a.id.localeCompare(b.id) : 0));
  for (const e of entries) {
    const entry: JournalEntry = { id: e.id, garageNumber: e.garageNumber, lineNumber: e.lineNumber, lineTitle: e.lineTitle, busModel: e.busModel, busSize: e.busSize, dateOfSighting: e.dateOfSighting, ...rideFields(e) };
    const group = byJournal.get(e.journalId);
    if (group) group.push(entry);
    else byJournal.set(e.journalId, [entry]);
  }
  return Object.values(data.journals).filter((j) => !j.deletedAt)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((j) => ({ id: j.id, name: j.name, ...restriction(j.networkId), entries: byJournal.get(j.id) ?? [] }));
}

function dedupeLines(lines: LineOption[]): LineOption[] {
  const seen = new Set<string>();
  return lines.filter((l) => { const key = `${l.number}\u0000${l.title}`; if (seen.has(key)) return false; seen.add(key); return true; });
}

/** Appends entries from [source] whose ids are not already in [target]; target wins for shared ids. */
export function mergeEntries(target: JournalEntry[], source: JournalEntry[]): JournalEntry[] {
  const ids = new Set(target.map((e) => e.id));
  return [...target, ...source.filter((e) => { if (ids.has(e.id)) return false; ids.add(e.id); return true; })];
}

/** Merges journal [sourceId] into [targetId] and drops the source (JournalMerge.mergeJournals). */
export function mergeJournals(journals: Journal[], sourceId: string, targetId: string): Journal[] {
  if (sourceId === targetId) return journals;
  const source = journals.find((j) => j.id === sourceId);
  if (!source || !journals.some((j) => j.id === targetId)) return journals;
  return journals.filter((j) => j.id !== sourceId).map((j) => (j.id === targetId ? { ...j, ...(j.networkId !== source.networkId ? {networkId:""} : {}), entries: mergeEntries(j.entries, source.entries) } : j));
}

/** JournalMerge.mergeCollections: match by id, then by name, union entries, never revive deleted rides. */
export function mergeCollections(target: Journal[], source: Journal[], deletedJournalIds: Set<string>, deletedEntryIds: Set<string>): Journal[] {
  const merged = [...target];
  for (const incoming of source) {
    const entries = incoming.entries.filter((e) => !deletedEntryIds.has(e.id));
    let index = merged.findIndex((j) => j.id === incoming.id);
    if (index < 0) index = merged.findIndex((j) => (j.networkId || "") === (incoming.networkId || "") && j.name.trim().toLowerCase() === incoming.name.trim().toLowerCase());
    if (index >= 0) merged[index] = { ...merged[index], ...(merged[index].networkId !== incoming.networkId ? {networkId:""} : {}), entries: mergeEntries(merged[index].entries, entries) };
    else if (deletedJournalIds.has(incoming.id)) { if (entries.length) merged.push({ ...incoming, id: newId(), entries }); }
    else merged.push({ ...incoming, entries });
  }
  return merged;
}

export const journalStore = new JournalStore();


export function normalizeRideTime(value: string): string | null {
  const time = value.trim();
  if (!time) return "";
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/.test(time)) return null;
  return time.length === 5 ? time + ":00" : time;
}

export function earlierExit(boarding = "", exit = ""): boolean {
  const start = normalizeRideTime(boarding), end = normalizeRideTime(exit);
  return Boolean(start && end && end < start);
}

export function currentRideTime(date = new Date()): string { return date.toTimeString().slice(0, 8); }
export function sightingSortKey(entry: JournalEntry): string { return `${entry.dateOfSighting} ${entry.timeOfSighting ?? ""}`; }

/** Validate snapshots without requiring the current catalog, which may have renamed/removed a stop. */
export function normalizeStationSelection(value: unknown): RideStationSelection | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid station selection.");
  const source = value as Record<string, unknown>;
  const text = (key: string, max: number, required = false): string | null => {
    const v = source[key];
    if (v == null && !required) return null;
    if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error(`Invalid station ${key}.`);
    return v;
  };
  const result: RideStationSelection = {
    stationId: text("stationId", 200, true)!, nameSnapshot: text("nameSnapshot", 300, true)!,
    stopCodeSnapshot: text("stopCodeSnapshot", 200), platformSnapshot: text("platformSnapshot", 200),
    catalogVersion: text("catalogVersion", 200), routeVariantId: text("routeVariantId", 200), directionId: text("directionId", 200),
    sequence: source.sequence == null ? null : source.sequence as number,
  };
  if (result.sequence != null && (!Number.isInteger(result.sequence) || result.sequence < 0 || result.sequence > 2147483647)) throw new Error("Invalid station sequence.");
  if ((result.routeVariantId == null) !== (result.sequence == null) || (result.sequence != null && !result.catalogVersion) || (result.directionId && !result.routeVariantId)) throw new Error("Incomplete station occurrence.");
  return result;
}

/** Preserve omissions from old data. Explicit blank times / null stations remain intentional clears. */
function restriction(networkId: unknown) {
  if (networkId === undefined) return {};
  if (networkId !== "" && networkId !== NS && networkId !== BG) throw new Error("Unknown collection network.");
  return { networkId: networkId as string };
}

export function rideFields(value: Partial<JournalEntry> | Record<string, unknown>): Partial<JournalEntry> {
  const result: Partial<JournalEntry> = {};
  for (const field of ["networkId","mode","operatorId","vehicleId","routeId","serviceNumber"] as const) {
    const item = value[field];
    if (item === undefined) continue;
    if (typeof item !== "string" || item.length > 200) throw new Error("Invalid " + field);
    result[field] = item;
  }
  if (result.networkId !== undefined && ![NS, BG].includes(result.networkId)) throw new Error("Unknown network.");
  if (result.mode !== undefined && !(result.networkId === BG ? ["bus","tram","electric_bus","minibus","bg_voz","trolleybus"] : ["bus"]).includes(result.mode)) throw new Error("Unknown transport mode.");
  if (result.routeId && result.routeId.startsWith("belgrade:") !== (result.networkId === BG)) throw new Error("Wrong route network.");
  if (value.entryKind !== undefined) {
    if (value.entryKind !== "ride" && value.entryKind !== "sighting" && value.entryKind !== "unknown") throw new Error("Invalid entry kind.");
    result.entryKind = value.entryKind;
  }
  for (const key of ["timeOfSighting", "exitTime"] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== "string") throw new Error("Invalid ride time.");
    const normalized = normalizeRideTime(value[key]);
    if (normalized === null) throw new Error("Time must be HH:mm or HH:mm:ss.");
    result[key] = normalized;
  }
  if (value.exitNextDay !== undefined) {
    if (typeof value.exitNextDay !== "boolean") throw new Error("Invalid exit day.");
    result.exitNextDay = value.exitNextDay;
  }
  for (const key of ["boardingStation", "exitStation"] as const) {
    if (value[key] !== undefined) result[key] = normalizeStationSelection(value[key]);
    const stop = result[key];
    if (stop && [stop.stationId,stop.routeVariantId].some(id => id && id.startsWith("belgrade:") !== (result.networkId === BG))) throw new Error("Wrong station network.");
  }
  if (value.isOpen !== undefined) {
    if (typeof value.isOpen !== "boolean") throw new Error("Invalid open log flag.");
    result.isOpen = value.isOpen && canKeepOpen(result);
  }
  return result;
}

/** A missing end alone never turns an old entry into an open log. */
export function canKeepOpen(entry: Partial<JournalEntry>) {
  return entry.entryKind === "ride" && !!entry.timeOfSighting && !entry.exitTime && !entry.exitStation;
}

/** Old exports stay valid; new snapshots survive imports and ID collisions/rekeying. */
export function decodeJournalImport(json: string, existing: Journal[]): Journal {
  const parsed = JSON.parse(json) as Partial<Journal>;
  if (!parsed || typeof parsed.name !== "string" || !Array.isArray(parsed.entries)) throw new Error("This file is not a BusLogger collection export.");
  const taken = new Set(existing.flatMap((j) => j.entries.map((e) => e.id)));
  return {
    id: typeof parsed.id === "string" && !existing.some((j) => j.id === parsed.id) ? parsed.id : newId(),
    name: parsed.name, ...restriction(parsed.networkId),
    entries: parsed.entries.map((e, index) => {
      if (!e || typeof e.garageNumber !== "string" || e.garageNumber.length > 50 || (!e.garageNumber.trim() && !str(e.lineNumber).trim() && e.mode !== "bg_voz") ||
          (parsed.networkId && parsed.networkId !== (e.networkId || NS)) ||
          [e.lineNumber, e.lineTitle, e.busModel, e.busSize, e.dateOfSighting].some((field) => field != null && typeof field !== "string")) {
        throw new Error(`Invalid ride at position ${index + 1}. No rides were imported.`);
      }
      const id = typeof e.id === "string" && !taken.has(e.id) ? e.id : newId();
      taken.add(id);
      return { id, garageNumber: e.garageNumber, lineNumber: e.lineNumber ?? "", lineTitle: e.lineTitle ?? "", busModel: e.busModel ?? "", busSize: e.busSize ?? "", dateOfSighting: e.dateOfSighting ?? "", ...rideFields(e) };
    }),
  };
}

export const kindLabels: Record<EntryKind, string> = { ride: "Ride", sighting: "Sighting", unknown: "Unclassified" };

/** Classify only the reviewed IDs, preserving edits made since the preview opened. */
export function classifyEntries(journal: Journal, ids: Set<string>, kind: Exclude<EntryKind, "unknown">): Journal {
  return { ...journal, entries: journal.entries.map((entry) =>
    ids.has(entry.id) && (entry.entryKind ?? "unknown") === "unknown" ? { ...entry, entryKind: kind } : entry) };
}

/** Look up each vehicle attribute independently across collections. Empty values are never suggestions. */
export function vehicleHistory(entries: JournalEntry[], garage: string, scope: Partial<Vehicle> = {}) {
  const key = vehicleKey({ ...scope, garageNumber: garage }).toLowerCase();
  let modelKey = "", sizeKey = "", lineKey = "", busModel = "", busSize = "", lineNumber = "", lineTitle = "";
  for (const e of entries) {
    if (!key || vehicleKey(e).toLowerCase() !== key) continue;
    // Keep the first log on a tie. Untimed entries already arrive newest first.
    const when = sightingSortKey(e);
    if (when > lineKey && e.lineNumber?.trim()) { lineKey = when; lineNumber = e.lineNumber.trim(); lineTitle = e.lineTitle?.trim() ?? ""; }
    if (when > modelKey && e.busModel?.trim()) { modelKey = when; busModel = e.busModel.trim(); }
    if (when > sizeKey && e.busSize?.trim()) { sizeKey = when; busSize = e.busSize.trim(); }
  }
  return { busModel, busSize, lineNumber, lineTitle };
}
