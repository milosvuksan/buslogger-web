"use client";

import { useMemo, useSyncExternalStore } from "react";
import { cloud } from "./cloud";
import { DEFAULT_LINES, DEFAULT_MODELS } from "./defaults";
import { journalStore, mergeJournals, newId } from "./store";
import type { Journal, JournalEntry, LineOption, Settings } from "./types";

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
    const lineOptions = stored?.lineOptions.length ? stored.lineOptions : DEFAULT_LINES;
    const busModels = stored?.busModels.length ? stored.busModels : DEFAULT_MODELS;
    const defaultJournalId = stored?.defaultJournalId && journals.some((j) => j.id === stored.defaultJournalId) ? stored.defaultJournalId : null;
    const queue = session !== null;

    const saveJournals = (next: Journal[]) => { journalStore.replaceJournals(ns, next, queue); cloud.schedule(); };
    const saveSettings = (patch: Partial<Settings>) => {
      journalStore.saveSettings(ns, {
        defaultJournalId: patch.defaultJournalId !== undefined ? patch.defaultJournalId : stored?.defaultJournalId ?? null,
        lineOptions: patch.lineOptions ?? lineOptions,
        busModels: patch.busModels ?? busModels,
      }, queue);
      cloud.schedule();
    };
    const withJournal = (journalId: string, change: (entries: JournalEntry[]) => JournalEntry[]) =>
      saveJournals(journals.map((j) => (j.id === journalId ? { ...j, entries: change(j.entries) } : j)));

    return {
      ready,
      session,
      syncState: state,
      namespace: ns,
      journals,
      allEntries: journals.flatMap((j) => j.entries),
      defaultJournalId: defaultJournalId ?? journals[0]?.id ?? null,
      lineOptions,
      busModels,
      conflicts: ready ? journalStore.conflicts(ns) : [],
      pendingCount: ready ? journalStore.pendingCount(ns) : 0,
      meta: ready ? journalStore.meta(ns) : { lastSyncedAt: null, lastError: null },

      createJournal(name: string): Journal {
        const journal = { id: newId(), name: name.trim(), entries: [] };
        saveJournals([...journals, journal]);
        if (!defaultJournalId) saveSettings({ defaultJournalId: journal.id });
        return journal;
      },
      importJournal(json: string): Journal {
        const parsed = JSON.parse(json) as Partial<Journal>;
        if (!parsed || typeof parsed.name !== "string" || !Array.isArray(parsed.entries)) throw new Error("This file is not a BusLogger collection export.");
        const journal: Journal = {
          id: typeof parsed.id === "string" && !journals.some((j) => j.id === parsed.id) ? parsed.id : newId(),
          name: parsed.name,
          entries: parsed.entries.filter((e): e is JournalEntry => !!e && typeof e === "object" && typeof (e as JournalEntry).garageNumber === "string").map((e) => ({
            id: typeof e.id === "string" ? e.id : newId(), garageNumber: e.garageNumber, lineNumber: e.lineNumber ?? "", lineTitle: e.lineTitle ?? "",
            busModel: e.busModel ?? "", busSize: e.busSize ?? "", dateOfSighting: e.dateOfSighting ?? "",
          })),
        };
        const taken = new Set(journals.flatMap((j) => j.entries.map((e) => e.id)));
        journal.entries = journal.entries.map((e) => (taken.has(e.id) ? { ...e, id: newId() } : e));
        saveJournals([...journals, journal]);
        return journal;
      },
      deleteJournal(journalId: string) {
        saveJournals(journals.filter((j) => j.id !== journalId));
        if (stored?.defaultJournalId === journalId) saveSettings({ defaultJournalId: journals.find((j) => j.id !== journalId)?.id ?? null });
      },
      renameJournal(journalId: string, name: string) {
        saveJournals(journals.map((j) => (j.id === journalId ? { ...j, name: name.trim() } : j)));
      },
      mergeJournal(sourceId: string, targetId: string) {
        saveJournals(mergeJournals(journals, sourceId, targetId));
        if (stored?.defaultJournalId === sourceId) saveSettings({ defaultJournalId: targetId });
      },
      addEntry(journalId: string, entry: Omit<JournalEntry, "id">) {
        withJournal(journalId, (entries) => [...entries, { ...entry, id: newId() }]);
        if (!defaultJournalId) saveSettings({ defaultJournalId: journalId });
      },
      updateEntry(journalId: string, entry: JournalEntry) {
        const owner = journals.find((j) => j.entries.some((e) => e.id === entry.id));
        if (owner && owner.id !== journalId) {
          saveJournals(journals.map((j) => j.id === owner.id ? { ...j, entries: j.entries.filter((e) => e.id !== entry.id) }
            : j.id === journalId ? { ...j, entries: [...j.entries, entry] } : j));
        } else withJournal(journalId, (entries) => entries.map((e) => (e.id === entry.id ? entry : e)));
      },
      deleteEntry(entryId: string) {
        saveJournals(journals.map((j) => ({ ...j, entries: j.entries.filter((e) => e.id !== entryId) })));
      },
      setDefaultJournal(journalId: string) { saveSettings({ defaultJournalId: journalId }); },
      saveLineOptions(options: LineOption[]) { saveSettings({ lineOptions: options }); },
      saveBusModels(models: string[]) { saveSettings({ busModels: models }); },
      findEntryByGarage(garage: string): JournalEntry | undefined {
        return journals.flatMap((j) => j.entries).find((e) => e.garageNumber.toLowerCase() === garage.toLowerCase());
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the store's change signal.
  }, [ready, version, ns, session, state]);
}

export type BusLogger = ReturnType<typeof useBusLogger>;
