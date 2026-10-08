// Browser port of the app's OfflineJournalStore + JournalMerge: journals live locally per namespace
// ("guest" or "account:<id>"), edits are diffed into queued sync mutations, and server changes are
// applied by revision. The web works fully offline/signed out, exactly like the mobile apps.
import type { Journal, JournalEntry, LineOption, Settings, SyncChange, SyncConflict, SyncMutation } from "./types";

type JournalRow = { id: string; name: string; revision: number; deletedAt: string | null };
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

function entryPayload(journalId: string, entry: JournalEntry) {
  return {
    id: entry.id, journalId, garageNumber: entry.garageNumber, lineNumber: entry.lineNumber, lineTitle: entry.lineTitle,
    busModel: entry.busModel, busSize: entry.busSize, dateOfSighting: entry.dateOfSighting,
  };
}

class JournalStore {
  private cache = new Map<string, NamespaceData>();
  private listeners = new Set<() => void>();
  private version = 0;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => {
        if (event.key?.startsWith(KEY_PREFIX)) { this.cache.delete(event.key.slice(KEY_PREFIX.length)); this.emit(); }
      });
    }
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getVersion = () => this.version;
  private emit() { this.version++; this.listeners.forEach((listener) => listener()); }

  private read(ns: string): NamespaceData {
    const cached = this.cache.get(ns);
    if (cached) return cached;
    let data = empty();
    try { const raw = localStorage.getItem(KEY_PREFIX + ns); if (raw) data = { ...data, ...JSON.parse(raw) }; } catch { /* corrupt or unavailable storage: start empty */ }
    this.cache.set(ns, data);
    return data;
  }

  private write(ns: string, data: NamespaceData) {
    this.cache.set(ns, data);
    try { localStorage.setItem(KEY_PREFIX + ns, JSON.stringify(data)); } catch { /* quota or private mode: keep the in-memory copy */ }
    this.emit();
  }

  private mutate(ns: string, change: (data: NamespaceData) => void) {
    const data = structuredClone(this.read(ns));
    change(data);
    this.write(ns, data);
  }

  loadJournals(ns: string): Journal[] { return journalsFrom(this.read(ns)); }

  /** Saves the whole journal list, queueing a mutation for every created, changed or removed row. */
  replaceJournals(ns: string, journals: Journal[], queue: boolean) {
    this.mutate(ns, (data) => this.replaceInto(data, journals, queue));
  }

  private replaceInto(data: NamespaceData, journals: Journal[], queue: boolean) {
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
      data.journals[journal.id] = { id: journal.id, name: journal.name, revision, deletedAt: null };
      if (!oldJournals[journal.id] || old.name !== journal.name) enqueue("journal", journal.id, "upsert", revision, { id: journal.id, name: journal.name });
      for (const entry of journal.entries) {
        const previous = oldEntries[entry.id] ?? data.entries[entry.id];
        const entryRevision = previous?.revision ?? 0;
        const changed = !oldEntries[entry.id] || previous.journalId !== journal.id || previous.garageNumber !== entry.garageNumber ||
          previous.lineNumber !== entry.lineNumber || previous.lineTitle !== entry.lineTitle || previous.busModel !== entry.busModel ||
          previous.busSize !== entry.busSize || previous.dateOfSighting !== entry.dateOfSighting;
        data.entries[entry.id] = { ...entry, journalId: journal.id, revision: entryRevision, deletedAt: null };
        if (changed) enqueue("entry", entry.id, "upsert", entryRevision, entryPayload(journal.id, entry));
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
    const changed = !old || old.defaultJournalId !== value.defaultJournalId ||
      JSON.stringify(old.lineOptions) !== JSON.stringify(value.lineOptions) || JSON.stringify(old.busModels) !== JSON.stringify(value.busModels);
    if (queue && changed) {
      data.pending.push({
        mutationId: newId(), entityType: "settings", entityId: "settings", operation: "upsert", baseRevision: old?.revision ?? 0,
        payload: { ...(value.defaultJournalId ? { defaultJournalId: value.defaultJournalId } : {}), lineOptions: value.lineOptions, busModels: value.busModels },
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

  rebase(ns: string, entityType: string, entityId: string, revision: number) {
    this.mutate(ns, (data) => { for (const m of data.pending) if (m.entityType === entityType && m.entityId === entityId) m.baseRevision = revision; });
  }

  cursor(ns: string): number { return this.read(ns).cursor; }
  meta(ns: string) { const data = this.read(ns); return { lastSyncedAt: data.lastSyncedAt, lastError: data.lastError }; }

  updateSyncMetadata(ns: string, cursor: number, error: string | null = null) {
    this.mutate(ns, (data) => { data.cursor = cursor; data.lastError = error; if (!error) data.lastSyncedAt = new Date().toISOString(); });
  }

  resetSyncedData(ns: string) {
    this.mutate(ns, (data) => { data.journals = {}; data.entries = {}; data.settings = null; data.conflicts = {}; });
  }

  applyChanges(ns: string, changes: SyncChange[]) {
    if (!changes.length) return;
    this.mutate(ns, (data) => { for (const change of changes) this.applyChange(data, change); });
  }

  private applyChange(data: NamespaceData, change: SyncChange) {
    const p = change.payload ?? {};
    const deletedAt = str(p.deletedAt) || null;
    if (change.entityType === "journal") {
      data.journals[change.entityId] = { id: change.entityId, name: str(p.name) || "Untitled journal", revision: change.revision, deletedAt };
    } else if (change.entityType === "entry") {
      const journalId = str(p.journalId);
      if (!journalId) return;
      data.entries[change.entityId] = {
        id: change.entityId, journalId, garageNumber: str(p.garageNumber), lineNumber: str(p.lineNumber), lineTitle: str(p.lineTitle),
        busModel: str(p.busModel), busSize: str(p.busSize), dateOfSighting: str(p.dateOfSighting), revision: change.revision, deletedAt,
      };
    } else if (change.entityType === "settings") {
      data.settings = {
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
          defaultJournalId: remote.defaultJournalId ?? sourceSettings.defaultJournalId,
          lineOptions: dedupeLines([...remote.lineOptions, ...sourceSettings.lineOptions]),
          busModels: [...new Set([...remote.busModels, ...sourceSettings.busModels])],
        } : sourceSettings, true);
      }
    });
    this.deleteNamespace(from);
  }

  deleteNamespace(ns: string) {
    this.cache.delete(ns);
    try { localStorage.removeItem(KEY_PREFIX + ns); } catch { /* ignore */ }
    this.emit();
  }
}

function journalsFrom(data: NamespaceData): Journal[] {
  const byJournal = new Map<string, JournalEntry[]>();
  const entries = Object.values(data.entries).filter((e) => !e.deletedAt)
    .sort((a, b) => b.dateOfSighting.localeCompare(a.dateOfSighting) || a.id.localeCompare(b.id));
  for (const e of entries) {
    const entry: JournalEntry = { id: e.id, garageNumber: e.garageNumber, lineNumber: e.lineNumber, lineTitle: e.lineTitle, busModel: e.busModel, busSize: e.busSize, dateOfSighting: e.dateOfSighting };
    byJournal.set(e.journalId, [...(byJournal.get(e.journalId) ?? []), entry]);
  }
  return Object.values(data.journals).filter((j) => !j.deletedAt)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((j) => ({ id: j.id, name: j.name, entries: byJournal.get(j.id) ?? [] }));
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
  return journals.filter((j) => j.id !== sourceId).map((j) => (j.id === targetId ? { ...j, entries: mergeEntries(j.entries, source.entries) } : j));
}

/** JournalMerge.mergeCollections: match by id, then by name, union entries, never revive deleted rides. */
export function mergeCollections(target: Journal[], source: Journal[], deletedJournalIds: Set<string>, deletedEntryIds: Set<string>): Journal[] {
  const merged = [...target];
  for (const incoming of source) {
    const entries = incoming.entries.filter((e) => !deletedEntryIds.has(e.id));
    let index = merged.findIndex((j) => j.id === incoming.id);
    if (index < 0) index = merged.findIndex((j) => j.name.trim().toLowerCase() === incoming.name.trim().toLowerCase());
    if (index >= 0) merged[index] = { ...merged[index], entries: mergeEntries(merged[index].entries, entries) };
    else if (deletedJournalIds.has(incoming.id)) { if (entries.length) merged.push({ ...incoming, id: newId(), entries }); }
    else merged.push({ ...incoming, entries });
  }
  return merged;
}

export const journalStore = new JournalStore();
