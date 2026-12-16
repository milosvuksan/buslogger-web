"use client";
import { preferences, type NetworkPreferences } from "./networks";


import { useMemo, useSyncExternalStore } from "react";
import { cloud } from "./cloud";
import { DEFAULT_LINES, DEFAULT_MODELS } from "./defaults";
import { classifyEntries, decodeJournalImport, journalStore, mergeJournals, newId } from "./store";
import { canTransfer } from "./transfer";
import type { EntryKind, Journal, JournalEntry, LineOption, Settings } from "./types";

const serverCloud = { session: null, state: { kind: "disabled" as const } };

/** One hook for the whole UI: local journals, settings, sync state and the app's journal actions. */
export function useBusLogger() {
  const version = useSyncExternalStore(journalStore.subscribe, journalStore.getVersion, () => -1);
  const { session, state } = useSyncExternalStore(cloud.subscribe, cloud.getSnapshot, () => serverCloud);
  const ready = version >= 0;
  const ns = session ? `account:${session.record.id}` : "guest";

  return useMemo(() => {
    const journals: Journal[] = ready ? journalStore.loadJournals(ns) : [];
    const stored = ready ? journalStore.loadSettings(ns) : null;
    const prefs = preferences(stored?.networkPreferences);
    const lineOptions = stored?.lineOptions.length ? stored.lineOptions : DEFAULT_LINES;
    const busModels = stored?.busModels.length ? stored.busModels : DEFAULT_MODELS;
    const defaultJournalId = stored?.defaultJournalId && journals.some((j) => j.id === stored.defaultJournalId) ? stored.defaultJournalId : null;
    const queue = session !== null;

    const edit = <T,>(action: (current: Journal[]) => T) => cloud.edit(ns, () => {
      const result = action(journalStore.loadJournals(ns));
      cloud.schedule();
      return result;
    });
    const saveJournals = (next: Journal[], baseRevisions?: Record<string, number>) =>
      journalStore.replaceJournals(ns, next, queue, baseRevisions);
    const saveSettings = (patch: Partial<Settings>) => {
      const latest = journalStore.loadSettings(ns);
      if ((patch.networkPreferences && latest?.networkPreferences !== stored?.networkPreferences) ||
          (patch.lineOptions && JSON.stringify(latest?.lineOptions) !== JSON.stringify(stored?.lineOptions)) ||
          (patch.busModels && JSON.stringify(latest?.busModels) !== JSON.stringify(stored?.busModels))) {
        throw new Error("Settings changed in another tab. Try again.");
      }
      journalStore.saveSettings(ns, {
        networkPreferences: latest?.networkPreferences,
        defaultJournalId: latest?.defaultJournalId ?? null,
        lineOptions: latest?.lineOptions ?? DEFAULT_LINES,
        busModels: latest?.busModels ?? DEFAULT_MODELS,
        ...patch,
      }, queue);
    };
    const requireJournal = (current: Journal[], id: string) => {
      const journal = current.find((j) => j.id === id);
      if (!journal) throw new Error("This collection is no longer available. Choose another collection.");
      return journal;
    };
    const requireEntry = (current: Journal[], original: JournalEntry, baseRevision?: number) => {
      const owner = current.find((j) => j.entries.some((e) => e.id === original.id));
      if (!owner) throw new Error("This entry was deleted while you were editing it.");
      const saved = owner.entries.find((e) => e.id === original.id);
      // Remote changes with a new revision follow the standard sync conflict flow.
      if ((baseRevision === undefined || journalStore.entryRevision(ns, original.id) === baseRevision) &&
          JSON.stringify(saved) !== JSON.stringify(original)) throw new Error("This entry changed in another tab. Reopen it before editing.");
      return owner;
    };

    return {
      ready,
      session,
      syncState: state,
      namespace: ns,
      journals,
      fullJournals: journals,
      prefs,
      activeNetwork: prefs.defaultNetwork,
      activeMode: "",
      onboarding: ready && !session && !stored && !journalStore.hasData(ns),
      saveNetworks: (value: NetworkPreferences) => edit(() => saveSettings({ networkPreferences: JSON.stringify(value) })),
      reassign: (original: JournalEntry[], mode: string) => edit(current => {
        const ids = new Set(original.map(e => e.id));
        for (const e of original) requireEntry(current, e);
        saveJournals(current.map(j => ({ ...j, entries: j.entries.map(e => !ids.has(e.id) ? e : {
          ...e, networkId:"belgrade", mode, operatorId:mode === "bg_voz" ? "Srbijavoz" : "", vehicleId:"", routeId:"",
          boardingStation:null, exitStation:null, busModel:mode === "bg_voz" ? "RVR 412/416" : e.busModel,
        }) })));
      }),
      restrict: (id: string, networkId:string) => edit(current => {
        requireJournal(current,id);
        saveJournals(current.map(j => j.id === id ? {...j,networkId} : j));
      }),
      allEntries: journals.flatMap((j) => j.entries),
      defaultJournalId: (defaultJournalId ?? journals[0]?.id ?? null) as string | null,
      lineOptions,
      busModels,
      conflicts: ready ? journalStore.conflicts(ns) : [],
      pendingCount: ready ? journalStore.pendingCount(ns) : 0,
      storageWarning: ready ? journalStore.storageWarning(ns) : null,
      meta: ready ? journalStore.meta(ns) : { lastSyncedAt: null, lastError: null },

      createJournal: (name: string, networkId = "") => edit((current) => {
        const journal = { id: newId(), name: name.trim(), networkId, entries: [] };
        saveJournals([...current, journal]);
        if (!journalStore.loadSettings(ns)?.defaultJournalId) saveSettings({ defaultJournalId: journal.id });
        return journal;
      }),
      importJournal: (json: string) => edit((current) => {
        const journal = decodeJournalImport(json, current);
        saveJournals([...current, journal]);
        return journal;
      }),
      deleteJournal: (journalId: string) => edit((current) => {
        if (JSON.stringify(requireJournal(current, journalId)) !== JSON.stringify(requireJournal(journals, journalId))) {
          throw new Error("Collection changed in another tab. Review it before deleting.");
        }
        const remaining = current.filter((j) => j.id !== journalId);
        saveJournals(remaining);
        if (journalStore.loadSettings(ns)?.defaultJournalId === journalId) saveSettings({ defaultJournalId: remaining[0]?.id ?? null });
      }),
      renameJournal: (journalId: string, name: string) => edit((current) => {
        requireJournal(current, journalId);
        saveJournals(current.map((j) => j.id === journalId ? { ...j, name: name.trim() } : j));
      }),
      mergeJournal: (sourceId: string, targetId: string) => edit((current) => {
        requireJournal(current, sourceId);
        requireJournal(current, targetId);
        saveJournals(mergeJournals(current, sourceId, targetId));
        if (journalStore.loadSettings(ns)?.defaultJournalId === sourceId) saveSettings({ defaultJournalId: targetId });
      }),
      classify: (journalId: string, ids: Set<string>, kind: Exclude<EntryKind, "unknown">) => edit((current) => {
        const journal = requireJournal(current, journalId);
        const updated = classifyEntries(journal, ids, kind);
        saveJournals(current.map((j) => j === journal ? updated : j));
        return updated.entries.filter((e, i) => e !== journal.entries[i]).length;
      }),
      addEntry: (journalId: string, entry: Omit<JournalEntry, "id">, transferFrom?: JournalEntry) => edit((current) => {
        const target = requireJournal(current, journalId);
        const previous = transferFrom && requireEntry(current, transferFrom);
        if (transferFrom && !canTransfer(transferFrom, entry)) {
          throw new Error("Check the boarding times before transferring.");
        }
        // One local write, even when the two legs belong to different collections.
        const next = { ...entry, id: newId() };
        saveJournals(current.map(j => {
          if (j !== target && j !== previous) return j;
          const entries = j.entries.map(e => e.id === transferFrom?.id
            ? { ...e, isOpen: false, exitTime: entry.timeOfSighting, exitNextDay: false }
            : e);
          if (j === target) entries.push(next);
          return { ...j, entries };
        }));
        if (!journalStore.loadSettings(ns)?.defaultJournalId) saveSettings({ defaultJournalId: journalId });
      }),
      entryRevision(entryId: string) { return journalStore.entryRevision(ns, entryId); },
      updateEntry: (journalId: string, entry: JournalEntry, original: JournalEntry, baseRevision: number) => edit((current) => {
        const owner = requireEntry(current, original, baseRevision);
        const target = requireJournal(current, journalId);
        saveJournals(current.map((j) => {
          if (j !== owner && j !== target) return j;
          const entries = j.entries.filter((e) => e.id !== entry.id);
          if (j === target) entries.push(entry);
          return { ...j, entries };
        }), { [entry.id]: baseRevision });
      }),
      deleteEntry: (original: JournalEntry) => edit((current) => {
        const owner = requireEntry(current, original);
        saveJournals(current.map(j => j === owner ? { ...j, entries: j.entries.filter(e => e.id !== original.id) } : j));
        // Undo under the same account lock. Restore only this row and keep any newer changes.
        return () => edit(latest => {
          const target = requireJournal(latest, owner.id);
          if (latest.some(j => j.entries.some(e => e.id === original.id))) {
            throw new Error("This entry already exists. Check the logbook.");
          }
          saveJournals(latest.map(j => j === target ? { ...j, entries: [...j.entries, original] } : j));
        });
      }),
      setDefaultJournal: (journalId: string) => edit((current) => {
        requireJournal(current, journalId);
        saveSettings({ defaultJournalId: journalId });
      }),
      saveLineOptions: (options: LineOption[]) => edit(() => saveSettings({ lineOptions: options })),
      saveBusModels: (models: string[]) => edit(() => saveSettings({ busModels: models })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the store's change signal.
  }, [ready, version, ns, session, state]);
}

export type BusLogger = ReturnType<typeof useBusLogger>;
