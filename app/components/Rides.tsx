"use client";

import { ChangeEvent, useMemo, useState } from "react";
import { getBusModelFromGarage, groupEntries, inDateRange, LogbookRange, LogbookSort, RANGES, SORT_LABELS } from "../lib/analytics";
import type { BusLogger } from "../lib/useBusLogger";
import type { Journal, JournalEntry } from "../lib/types";
import RideDialog from "./RideDialog";
import { BusLogo, EmptyState, Eyebrow, Icon, IconButton, KeyValueRow, Menu, Modal, Panel, Pill, PillRow, ScreenHeader, SectionLabel, Tag, toast } from "./ui";

type Filters = { search: string; lines: string[]; models: string[]; sizes: string[] };
const NO_FILTERS: Filters = { search: "", lines: [], models: [], sizes: [] };

type Props = {
  logger: BusLogger;
  journalId: string | null;
  onSelectJournal: (id: string) => void;
  garage: string | null;
  onOpenBus: (garage: string | null) => void;
  onLog: (journalId: string) => void;
  onCreateJournal: () => void;
};

export function exportJournal(journal: Journal) {
  const blob = new Blob([JSON.stringify(journal, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `journal_${journal.name.replace(/\s+/g, "_")}_${Date.now()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${journal.name}`);
}

/** JournalScreen.kt: rides grouped by bus inside the selected collection. */
export default function Rides({ logger, journalId, onSelectJournal, garage, onOpenBus, onLog, onCreateJournal }: Props) {
  const journals = logger.journals;
  const selected = journals.find((j) => j.id === journalId) ?? journals.find((j) => j.id === logger.defaultJournalId) ?? journals[0];
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<LogbookSort>("GARAGE_ASC");
  const [range, setRange] = useState<LogbookRange>("ALL");
  const [dialog, setDialog] = useState<"filters" | "delete" | "merge" | "rename" | null>(null);
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  const entries = useMemo(() => selected?.entries ?? [], [selected]);
  const everyEntry = logger.allEntries;
  const filtered = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    return entries.filter((e) =>
      (!query || [e.garageNumber, e.lineNumber, e.lineTitle, e.busModel].some((v) => v.toLowerCase().includes(query))) &&
      (!filters.lines.length || filters.lines.includes(e.lineNumber)) &&
      (!filters.models.length || filters.models.includes(e.busModel)) &&
      (!filters.sizes.length || filters.sizes.includes(e.busSize)) &&
      inDateRange(e, range));
  }, [entries, filters, range]);
  const groups = useMemo(() => groupEntries(filtered, sort), [filtered, sort]);
  const activeFilters = (filters.search.trim() ? 1 : 0) + (filters.lines.length ? 1 : 0) + (filters.models.length ? 1 : 0) + (filters.sizes.length ? 1 : 0);
  const clear = () => { setFilters(NO_FILTERS); setRange("ALL"); };

  if (!journals.length) {
    return <><ScreenHeader title="Rides" />
      <EmptyState icon="bus" title="No collections yet" subtitle="Rides live in collections — one for everything, or split by city, depot or season." action="Create collection" onAction={onCreateJournal} />
    </>;
  }

  const busEntries = garage ? entries.filter((e) => e.garageNumber === garage) : [];
  if (garage && selected) {
    if (!busEntries.length) {
      return <><ScreenHeader title={`Bus #${garage}`}><IconButton icon="back" label="Back" onClick={() => onOpenBus(null)} /></ScreenHeader>
        <EmptyState icon="bus" title={`No rides on bus ${garage} in ${selected.name}`} subtitle="Pick another collection or go back to your rides." action="Back to rides" onAction={() => onOpenBus(null)} /></>;
    }
    return <>
      <BusDetail garage={garage} entries={busEntries} onBack={() => onOpenBus(null)} onEdit={setEditing} onLog={() => onLog(selected.id)} />
      {editing && <RideDialog logger={logger} journalId={selected.id} entry={editing} onClose={() => setEditing(null)} onDeleted={() => { if (busEntries.length <= 1) onOpenBus(null); }} />}
    </>;
  }

  const lineChoices = [...new Map(everyEntry.filter((e) => e.lineNumber.trim()).map((e) => [e.lineNumber, e.lineTitle])).entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  const modelChoices = [...new Set(everyEntry.map((e) => e.busModel).filter((m) => m.trim()))].sort();
  const sizeChoices = [...new Set(everyEntry.map((e) => e.busSize).filter((s) => s.trim()))].sort();

  return <>
    <ScreenHeader title="Rides">
      <Menu label="Collection actions" items={[
        { label: "New collection", icon: "plus", onSelect: onCreateJournal },
        { label: "Rename", icon: "edit", onSelect: () => setDialog("rename") },
        { label: "Export JSON", icon: "download", onSelect: () => selected && exportJournal(selected) },
        { label: "Merge into…", icon: "merge", onSelect: () => setDialog("merge"), disabled: journals.length < 2 },
        { label: "Delete collection", icon: "trash", onSelect: () => setDialog("delete"), danger: true },
      ]} />
      <IconButton icon="plus" label="Log a ride" filled onClick={() => selected && onLog(selected.id)} />
    </ScreenHeader>

    {journals.length > 1 && <PillRow>{journals.map((j) => <Pill key={j.id} label={j.name} count={j.entries.length} selected={j.id === selected?.id} onClick={() => onSelectJournal(j.id)} />)}</PillRow>}

    <div className="toolbar">
      <label className="search-field"><Icon name="search" /><span className="sr-only">Search rides</span><input value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="Garage no., line or model" /></label>
      <IconButton icon="filter" label="Filters" badge={activeFilters} onClick={() => setDialog("filters")} />
    </div>
    <div className="option-row">
      <label className="option-chip"><Eyebrow tone="muted">Sort</Eyebrow><select value={sort} onChange={(e) => setSort(e.target.value as LogbookSort)}>{(Object.keys(SORT_LABELS) as LogbookSort[]).map((key) => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}</select></label>
      <label className="option-chip"><Eyebrow tone="muted">Range</Eyebrow><select value={range} onChange={(e) => setRange(e.target.value as LogbookRange)}>{(Object.keys(RANGES) as LogbookRange[]).map((key) => <option key={key} value={key}>{RANGES[key].label}</option>)}</select></label>
    </div>
    <div className="count-row"><Eyebrow tone="muted">{filtered.length} rides · {groups.length} buses</Eyebrow>{(activeFilters > 0 || range !== "ALL") && <button type="button" className="text-button" onClick={clear}>Clear ×</button>}</div>

    {!entries.length ? <EmptyState icon="bus" title={`No rides in ${selected?.name ?? "this collection"}`} subtitle="Every ride you log shows up here, grouped by bus." action="Log first ride" onAction={() => selected && onLog(selected.id)} />
      : !groups.length ? <EmptyState icon="filter" title="Nothing matches" subtitle="Try a broader search or clear the line, model, size or date filters." action="Clear filters" onAction={clear} />
      : <div className="fleet-grid">{groups.map((g) => <FleetCard key={g.garageNumber} garage={g.garageNumber} entries={g.entries} onClick={() => onOpenBus(g.garageNumber)} />)}</div>}

    {dialog === "filters" && <Modal eyebrow="Rides" title="Filters" subtitle="Narrow the list by line, model or size." onClose={() => setDialog(null)}
      footer={<><button type="button" className="button button-ghost" onClick={() => setFilters({ ...NO_FILTERS, search: filters.search })}>Reset</button><button type="button" className="button button-primary" onClick={() => setDialog(null)}>Show {filtered.length} rides</button></>}>
      <FilterGroup title="Lines" options={lineChoices.map(([n, t]) => ({ value: n, label: n, hint: t }))} selected={filters.lines} onChange={(lines) => setFilters({ ...filters, lines })} />
      <FilterGroup title="Models" options={modelChoices.map((m) => ({ value: m, label: m }))} selected={filters.models} onChange={(models) => setFilters({ ...filters, models })} />
      <FilterGroup title="Sizes" options={sizeChoices.map((s) => ({ value: s, label: s }))} selected={filters.sizes} onChange={(sizes) => setFilters({ ...filters, sizes })} />
    </Modal>}

    {dialog === "delete" && selected && <Modal title="Delete collection" subtitle="This removes the collection and every ride inside it." onClose={() => setDialog(null)}
      footer={<><button type="button" className="button button-ghost" onClick={() => setDialog(null)}>Cancel</button><button type="button" className="button button-danger" onClick={() => { logger.deleteJournal(selected.id); setDialog(null); toast(`Deleted ${selected.name}`); }}>Delete</button></>}>
      <p className="muted">“{selected.name}” has {selected.entries.length} {selected.entries.length === 1 ? "ride" : "rides"}.{logger.session ? " It will also be removed from your other devices; it stays in version history for 90 days." : ""}</p>
    </Modal>}

    {dialog === "merge" && selected && <MergeDialog source={selected} targets={journals.filter((j) => j.id !== selected.id)} onClose={() => setDialog(null)}
      onMerge={(target) => { logger.mergeJournal(selected.id, target.id); onSelectJournal(target.id); setDialog(null); toast(`Merged into ${target.name}`); }} />}

    {dialog === "rename" && selected && <RenameDialog journal={selected} onClose={() => setDialog(null)} onRename={(name) => { logger.renameJournal(selected.id, name); setDialog(null); }} />}
  </>;
}

function FleetCard({ garage, entries, onClick }: { garage: string; entries: JournalEntry[]; onClick: () => void }) {
  const latest = entries[0];
  const model = latest.busModel || getBusModelFromGarage(garage);
  const lines = [...new Set(entries.map((e) => e.lineNumber).filter((l) => l.trim()))];
  return <Panel onClick={onClick} className="fleet-card">
    <BusLogo garage={garage} />
    <div className="fleet-main">
      <div className="fleet-title"><b className="mono">{garage}</b>{lines.slice(0, 3).map((l) => <Tag key={l}>{l}</Tag>)}{lines.length > 3 && <small className="mono muted">+{lines.length - 3}</small>}</div>
      <small className="muted">{[model, latest.busSize].filter((v) => v.trim()).join(" · ") || "Unknown model"}</small>
    </div>
    <div className="fleet-count"><b className={`mono${entries.length > 1 ? " accent" : ""}`}>{entries.length}×</b><small className="mono muted">{latest.dateOfSighting}</small></div>
  </Panel>;
}

function BusDetail({ garage, entries, onBack, onEdit, onLog }: { garage: string; entries: JournalEntry[]; onBack: () => void; onEdit: (e: JournalEntry) => void; onLog: () => void }) {
  const sorted = [...entries].sort((a, b) => b.dateOfSighting.localeCompare(a.dateOfSighting));
  const latest = sorted[0];
  const lineCounts = [...entries.reduce((m, e) => (e.lineNumber.trim() ? m.set(e.lineNumber, (m.get(e.lineNumber) ?? 0) + 1) : m), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return <>
    <ScreenHeader title={`Bus #${garage}`}><IconButton icon="plus" label="Log this bus again" onClick={onLog} /><IconButton icon="back" label="Back" onClick={onBack} /></ScreenHeader>
    <div className="detail-grid">
      <Panel highlighted>
        <div className="bus-hero"><BusLogo garage={garage} size={56} /><div><h2>{latest.busModel || getBusModelFromGarage(garage) || "Unknown model"}</h2><small className="muted">{latest.busSize || "Size not set"}</small></div>
          <div className="bus-hero-count"><strong className="mono">{entries.length}</strong><Eyebrow tone="muted">{entries.length === 1 ? "ride" : "rides"}</Eyebrow></div></div>
        <div className="hairline" />
        <KeyValueRow label="First ride" value={sorted[sorted.length - 1].dateOfSighting} />
        <KeyValueRow label="Last ride" value={latest.dateOfSighting} />
        {lineCounts.length > 0 && <><Eyebrow tone="muted">Lines on this bus</Eyebrow><PillRow>{lineCounts.map(([line, count]) => <Tag key={line}>{line} · {count}</Tag>)}</PillRow></>}
      </Panel>
      <div>
        <SectionLabel title="Ride history" />
        <Panel flush>{sorted.map((e) => <button type="button" key={e.id} className="history-row" aria-label={`Edit ride on ${e.dateOfSighting}${e.lineNumber ? `, line ${e.lineNumber}` : ""}`} onClick={() => onEdit(e)}>
          <span className="mono">{e.dateOfSighting}</span>{e.lineNumber && <Tag>{e.lineNumber}</Tag>}<span className="muted ride-detail">{e.lineTitle}</span><Icon name="edit" size={16} />
        </button>)}</Panel>
      </div>
    </div>
  </>;
}

function FilterGroup({ title, options, selected, onChange }: { title: string; options: { value: string; label: string; hint?: string }[]; selected: string[]; onChange: (v: string[]) => void }) {
  if (!options.length) return null;
  return <fieldset className="filter-group"><legend><Eyebrow tone="muted">{title}</Eyebrow></legend>
    <div className="pill-row wrap">{options.map((o) => <Pill key={o.value} label={o.label} selected={selected.includes(o.value)} onClick={() => onChange(selected.includes(o.value) ? selected.filter((v) => v !== o.value) : [...selected, o.value])} />)}</div>
  </fieldset>;
}

function MergeDialog({ source, targets, onClose, onMerge }: { source: Journal; targets: Journal[]; onClose: () => void; onMerge: (target: Journal) => void }) {
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const chosen = targets.find((t) => t.id === target);
  return <Modal title="Merge collection" subtitle={`Move all ${source.entries.length} rides from “${source.name}” into another collection, then remove “${source.name}”. Duplicate rides are skipped.`} onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="button" className="button button-primary" disabled={!chosen} onClick={() => chosen && onMerge(chosen)}>Merge</button></>}>
    <div className="radio-list">{targets.map((j) => <label key={j.id} className="radio-row"><input type="radio" name="merge-target" checked={target === j.id} onChange={() => setTarget(j.id)} /><span>{j.name}</span><small className="mono muted">{j.entries.length}</small></label>)}</div>
  </Modal>;
}

function RenameDialog({ journal, onClose, onRename }: { journal: Journal; onClose: () => void; onRename: (name: string) => void }) {
  const [name, setName] = useState(journal.name);
  return <Modal title="Rename collection" onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="rename-form" className="button button-primary" disabled={!name.trim()}>Save</button></>}>
    <form id="rename-form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onRename(name); }}><label>Collection name<input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></label></form>
  </Modal>;
}

/** "New collection" with the app's "Import from JSON" option. */
export function CreateJournalDialog({ logger, onClose, onCreated }: { logger: BusLogger; onClose: () => void; onCreated: (journal: Journal) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try { const journal = logger.importJournal(await file.text()); toast("Collection imported"); onCreated(journal); }
    catch (reason) { setError(reason instanceof Error ? `Failed to read file: ${reason.message}` : "Failed to read file"); }
  }
  return <Modal title="New collection" subtitle="Rides are grouped into collections. Most people only need one." onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="create-journal" className="button button-primary" disabled={!name.trim()}>Create</button></>}>
    <form id="create-journal" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onCreated(logger.createJournal(name)); }}>
      <label>Collection name<input value={name} maxLength={200} placeholder="My rides" onChange={(e) => setName(e.target.value)} /></label>
    </form>
    <p className="muted small">Or import an existing JSON export from the app.</p>
    <label className="button button-ghost button-block file-button"><Icon name="upload" size={16} /> Import from JSON<input type="file" accept="application/json,.json" onChange={importFile} /></label>
    {error && <p className="form-error">{error}</p>}
  </Modal>;
}
