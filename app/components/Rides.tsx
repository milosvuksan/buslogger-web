"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { modeLabel } from "../lib/fleet.js";
import { groupKey,vehicleLabel,cityName,lineKey } from "../lib/identity";
import { modelOf, groupEntries, inDateRange, LogbookRange, LogbookSort, RANGES, SORT_LABELS } from "../lib/analytics";
import { kindLabels, sightingSortKey } from "../lib/store";
import { stationSearchText, stationSummary } from "../lib/transit";
import type { BusLogger } from "../lib/useBusLogger";
import type { EntryKind, Journal, JournalEntry } from "../lib/types";
import RideDialog from "./RideDialog";
import { LineBadge } from "./OpenLogs";
import { BusLogo, EmptyState, Eyebrow, Icon, IconButton, KeyValueRow, Menu, Modal, Panel, Pill, PillRow, ScreenHeader, SectionLabel, Tag, toast, unnumberedTitle, useShowMore } from "./ui";

type Filters = { search: string; lines: string[]; models: string[]; sizes: string[] };
const NO_FILTERS: Filters = { search: "", lines: [], models: [], sizes: [] };

type Props = {
  logger: BusLogger;
  journalId: string | null;
  onSelectJournal: (id: string) => void;
  garage: string | null;
  onOpenBus: (garage: string | null, replace?: boolean) => void;
  onLog: (journalId: string, garage?: string) => void;
  onFilterKindChange?: (isSighting: boolean) => void;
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

/** JournalScreen.kt: rides grouped by vehicle inside the selected collection. */
export default function Rides({ logger, journalId, onSelectJournal, garage, onOpenBus, onLog, onFilterKindChange, onCreateJournal }: Props) {
  const journals = logger.journals;
  const selected = journals.find((j) => j.id === journalId) ?? journals.find((j) => j.id === logger.defaultJournalId) ?? journals[0];
  const full = logger.fullJournals.find(j => j.id === selected?.id);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const viewKey = "buslogger:logbook-view:" + logger.namespace;
  const [byVehicle, setByVehicle] = useState(() => {
    try { return localStorage.getItem(viewKey) === "vehicle"; } catch { return false; }
  });
  function changeView(vehicle: boolean) {
    setByVehicle(vehicle);
    try { localStorage.setItem(viewKey, vehicle ? "vehicle" : "entries"); } catch { /* Keep it in memory. */ }
  }
  const [sort, setSort] = useState<LogbookSort>("GARAGE_ASC");
  const [oldest, setOldest] = useState(false);
  const [kind, setKind] = useState<EntryKind | "all">("all");
  useEffect(() => {
    onFilterKindChange?.(kind === "sighting");
    return () => onFilterKindChange?.(false);
  }, [kind, onFilterKindChange]);
  const [review, setReview] = useState<Journal | null>(null);
  const [range, setRange] = useState<LogbookRange>("ALL");
  const [dialog, setDialog] = useState<"filters" | "export" | "delete" | "merge" | "rename" | null>(null);
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  const entries = useMemo(() => selected?.entries ?? [], [selected]);
  const filtered = useMemo(() => {
    const query = stationSearchText(filters.search);
    return entries.filter((e) =>
      (kind === "all" || (e.entryKind ?? "unknown") === kind) &&
      (!query || [vehicleLabel(e), e.garageNumber, e.serviceNumber || "", e.lineNumber, e.lineTitle, e.busModel, e.boardingStation?.nameSnapshot ?? "", e.exitStation?.nameSnapshot ?? ""].some((v) => stationSearchText(v).includes(query))) &&
      (!filters.lines.length || filters.lines.includes(lineKey(e))) &&
      (!filters.models.length || filters.models.includes(e.busModel)) &&
      (!filters.sizes.length || filters.sizes.includes(e.busSize)) &&
      inDateRange(e, range));
  }, [entries, filters, range, kind]);
  const hiddenCount = Math.max(0,(full?.entries.length ?? 0) - filtered.length);
  const unclassified = filtered.filter((e) => (e.entryKind ?? "unknown") === "unknown");
  const groups = useMemo(() => byVehicle ? groupEntries(filtered, sort) : [], [byVehicle, filtered, sort]);
  const activeFilters = Number(kind !== "all") + Number(range !== "ALL") + (filters.lines.length ? 1 : 0) + (filters.models.length ? 1 : 0) + (filters.sizes.length ? 1 : 0);
  const clear = () => { setFilters(NO_FILTERS); setRange("ALL"); setKind("all"); };

  if (!journals.length) {
    return <><ScreenHeader title="Logbook" />
      <EmptyState icon="bus" title="No collections yet" subtitle="Group rides and sightings in collections, one for everything, or split by city, depot or season." action="Create collection" onAction={onCreateJournal} />
    </>;
  }

  const busEntries = garage ? filtered.filter((e) => groupKey(e) === garage) : [];
  if (garage && selected) {
    const total = entries.filter((entry) => groupKey(entry) === garage).length;
    if (!busEntries.length) {
      const label = garage.startsWith("entry:") || garage.startsWith("BG · BG Voz · Entry ") ? "Logbook entry" : garage.startsWith("BG ·") ? garage : "Bus #" + garage;
      if (total) return <><ScreenHeader title={label}><IconButton icon="back" label="Back" onClick={() => onOpenBus(null)} /></ScreenHeader>
        <EmptyState icon="filter" title="No matching entries" subtitle={`Clear the filters to see ${total} hidden in ${selected.name}.`} action="Clear filters" onAction={clear} /></>;
      return <><ScreenHeader title={label}><IconButton icon="back" label="Back" onClick={() => onOpenBus(null)} /></ScreenHeader>
        <EmptyState icon="bus" title={`No entries for ${label} in ${selected.name}`} subtitle="Pick another collection or go back to your rides." action="Back to logbook" onAction={() => onOpenBus(null)} /></>;
    }
    return <>
      <BusDetail garage={garage} entries={busEntries} collection={selected.name} total={total} onClear={clear} onBack={() => onOpenBus(null)} onEdit={setEditing} onLog={() => onLog(selected.id, garage)} />
      {editing && <RideDialog logger={logger} journalId={selected.id} entry={editing} onClose={() => setEditing(null)} onMoved={(target, number) => {
        if (target !== selected.id) onSelectJournal(target);
        clear();
        onOpenBus(number, true);
      }} onDeleted={() => { if (busEntries.length <= 1) onOpenBus(null, true); }} />}
    </>;
  }

  const lineChoices = [...new Map(entries.filter((e) => e.lineNumber.trim()).map((e) => [lineKey(e), e.lineTitle])).entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  const modelChoices = [...new Set(entries.map((e) => e.busModel).filter((m) => m.trim()))].sort();
  const sizeChoices = [...new Set(entries.map((e) => e.busSize).filter((s) => s.trim()))].sort();

  return <>
    <ScreenHeader title="Logbook" subtitle={journals.length === 1 ? selected?.name : undefined}>
      <Menu label="Collection actions" items={[
        { label: "New collection", icon: "plus", onSelect: onCreateJournal },
        { label: "Rename", icon: "edit", onSelect: () => setDialog("rename") },
        { label: "Export JSON", icon: "download", onSelect: () => hiddenCount ? setDialog("export") : full && exportJournal(full) },
        { label: "Merge into…", icon: "merge", onSelect: () => setDialog("merge"), disabled: journals.length < 2 },
        { label: "Delete collection", icon: "trash", onSelect: () => setDialog("delete"), danger: true },
      ]} />
    </ScreenHeader>

    {journals.length > 1 && <label className="collection-picker">Collection
      <select value={selected?.id} onChange={(event) => onSelectJournal(event.target.value)}>
        {journals.map((j) => <option key={j.id} value={j.id}>{j.name} · {j.entries.length}{j.id === logger.defaultJournalId ? " · Default" : ""}</option>)}
      </select>
    </label>}

    <div className="logbook-tools">
      <div className="segmented-tabs logbook-views" role="group" aria-label="Logbook view">
        <button type="button" className={byVehicle ? "" : "active"} aria-pressed={!byVehicle} onClick={() => changeView(false)}>Entries</button>
        <button type="button" className={byVehicle ? "active" : ""} aria-pressed={byVehicle} onClick={() => changeView(true)}>By vehicle</button>
      </div>
      <select aria-label="Entry type" value={kind} onChange={e => setKind(e.target.value as EntryKind | "all")}>
        <option value="all">All entries</option>
        <option value="ride">Rides</option>
        <option value="sighting">Sightings</option>
        <option value="unknown">Unclassified</option>
      </select>
      <div className="toolbar">
      <label className="search-field"><Icon name="search" /><span className="sr-only">Search logbook</span><input type="search" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="Line, number, stop or model" /></label>
        <IconButton icon="filter" label="Filters" badge={activeFilters} onClick={() => setDialog("filters")} />
      </div>
    </div>
    <div className="count-row"><span role="status"><Eyebrow tone="muted">{filtered.length} {filtered.length === 1 ? "entry" : "entries"}{byVehicle && <> · {groups.length} {groups.length === 1 ? "group" : "groups"}</>}</Eyebrow></span>{(activeFilters > 0 || filters.search) && <button type="button" className="text-button" onClick={clear}>Clear ×</button>}</div>

    {unclassified.length > 0 && selected && <div className="review-entries">
      <span>{unclassified.length} unclassified</span>
      <button type="button" className="text-button" onClick={() => setReview({ ...selected, entries: unclassified })}>Classify entries</button>
    </div>}
    {review && <ClassifyDialog journal={review} logger={logger} onClose={() => setReview(null)} />}
    {!entries.length ? <EmptyState icon="bus" title={`No entries in ${selected?.name ?? "this collection"}`} subtitle="Log by line or vehicle number. Entries with the same vehicle share a history." action="Log first ride" onAction={() => selected && onLog(selected.id)} />
      : !filtered.length ? <EmptyState icon="filter" title="Nothing matches" subtitle="Try a broader search or clear the line, model, size or date filters." action="Clear filters" onAction={clear} />
      : !byVehicle ? <EntryList entries={filtered} oldest={oldest} onEdit={setEditing} />
      : <div className="fleet-grid">{groups.map((g) => <FleetCard showCity={logger.prefs.enabled.length > 1} key={g.garageNumber} garage={g.garageNumber} entries={g.entries} onClick={() => onOpenBus(g.garageNumber)} />)}</div>}

    {editing && selected && <RideDialog logger={logger} journalId={selected.id} entry={editing} onClose={() => setEditing(null)}
      onMoved={target => { if (target !== selected.id) onSelectJournal(target); }} />}
    {dialog === "filters" && <Modal eyebrow="Logbook" title="Filters" onClose={() => setDialog(null)}
      footer={<><button type="button" className="button button-ghost" onClick={() => {
        setFilters({ ...NO_FILTERS, search: filters.search });
        setRange("ALL"); setKind("all"); setOldest(false); setSort("GARAGE_ASC");
      }}>Reset</button><button type="button" className="button button-primary" onClick={() => setDialog(null)}>Show {filtered.length} entries</button></>}>
    <div className="option-row entry-options">
      <label className="option-chip"><Eyebrow tone="muted">Sort</Eyebrow>{!byVehicle
        ? <select value={oldest ? "oldest" : "newest"} onChange={e => setOldest(e.target.value === "oldest")}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
        : <select value={sort} onChange={(e) => setSort(e.target.value as LogbookSort)}>{(Object.keys(SORT_LABELS) as LogbookSort[]).map((key) => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}</select>}</label>
      <label className="option-chip"><Eyebrow tone="muted">Range</Eyebrow><select value={range} onChange={(e) => setRange(e.target.value as LogbookRange)}>{(Object.keys(RANGES) as LogbookRange[]).map((key) => <option key={key} value={key}>{RANGES[key].label}</option>)}</select></label>
    </div>
      {!lineChoices.length && !modelChoices.length && !sizeChoices.length && <p className="muted">No lines, models or sizes have been recorded in this collection.</p>}
      <FilterGroup title="Lines" options={lineChoices.map(([n, t]) => ({ value: n, label: n, hint: t }))} selected={filters.lines} onChange={(lines) => setFilters({ ...filters, lines })} />
      <FilterGroup title="Models" options={modelChoices.map((m) => ({ value: m, label: m }))} selected={filters.models} onChange={(models) => setFilters({ ...filters, models })} />
      <FilterGroup title="Sizes" options={sizeChoices.map((s) => ({ value: s, label: s }))} selected={filters.sizes} onChange={(sizes) => setFilters({ ...filters, sizes })} />
    </Modal>}

    {dialog === "export" && full && <Modal title="Export full collection?" subtitle={full.name} onClose={() => setDialog(null)}
      footer={<><button type="button" className="button button-ghost" onClick={() => setDialog(null)}>Cancel</button>
      <button type="button" className="button button-primary" onClick={() => {exportJournal(full);setDialog(null);}}>Export all {full.entries.length}</button></>}>
      <p>The backup includes {hiddenCount} hidden by your filters, along with private times and stations.</p>
    </Modal>}
    {dialog === "delete" && selected && <Modal title="Delete collection" subtitle="This removes the collection and every entry inside it." onClose={() => setDialog(null)}
      footer={<><button type="button" className="button button-ghost" onClick={() => setDialog(null)}>Cancel</button><button type="button" className="button button-danger" onClick={() => logger.deleteJournal(selected.id).then(() => { setDialog(null); toast(`Deleted ${selected.name}`); }).catch((e) => toast(e.message))}>Delete</button></>}>
      {hiddenCount > 0 && <p className="notice warning">This also deletes {hiddenCount} hidden by your filters.</p>}
      <p className="muted">“{selected.name}” has {full?.entries.length} {full?.entries.length === 1 ? "entry" : "entries"}.{logger.session ? " It will also be removed from your other devices; it stays in version history for 90 days." : ""}</p>
    </Modal>}

    {dialog === "merge" && selected && <MergeDialog source={full || selected} targets={logger.fullJournals.filter((j) => j.id !== selected.id)} onClose={() => setDialog(null)}
      onMerge={(target) => logger.mergeJournal(selected.id, target.id).then(() => { onSelectJournal(target.id); setDialog(null); toast(`Merged into ${target.name}`); }).catch((e) => toast(e.message))} />}

    {dialog === "rename" && selected && <RenameDialog journal={selected} onClose={() => setDialog(null)} onRename={(name) => logger.renameJournal(selected.id, name).then(() => setDialog(null)).catch((e) => toast(e.message))} />}
  </>;
}

function EntryList({ entries, oldest, onEdit }: {
  entries: JournalEntry[]; oldest: boolean; onEdit: (entry: JournalEntry) => void;
}) {
  const [limit, setLimit] = useState(40);
  const more = useShowMore(limit, ".history-row", () => setLimit(n => n + 40));
  const ordered = useMemo(() => [...entries].sort((a,b) =>
    (oldest ? 1 : -1) * sightingSortKey(a).localeCompare(sightingSortKey(b))), [entries,oldest]);
  return <Panel flush className="entry-list">
    {ordered.slice(0,limit).map(e => {
      const line = e.lineNumber ? unnumberedTitle(e) : "";
      const vehicle = e.garageNumber.trim();
      const stations = stationSummary(e);
      const facts = [cityName(e.networkId || "novi_sad"),modeLabel(e.mode || "bus"),kindLabels[e.entryKind ?? "unknown"],
        e.operatorId,e.busModel,e.busSize,e.serviceNumber && `Service ${e.serviceNumber}`].filter(Boolean).join(" · ");
      return <button type="button" key={e.id} className="history-row" onClick={() => onEdit(e)}>
        <LineBadge entry={e}/>
        <span className="entry-summary">
          <span className="sr-only">Edit {kindLabels[e.entryKind ?? "unknown"]} · {line}</span>
          <strong>{stations || e.lineTitle || line || vehicle || unnumberedTitle(e)}{e.isOpen && <Tag>Open</Tag>}</strong>
          <span>{vehicle && "#" + vehicle + " · "}{facts}</span>
        </span>
        <span className="entry-date mono">
          <span>{e.dateOfSighting}</span>
          {(e.timeOfSighting || e.exitTime) && <span>{e.timeOfSighting}{e.exitTime && " → " + e.exitTime + (e.exitNextDay ? " (+1 day)" : "")}</span>}
        </span>
        <Icon name="edit" size={16} />
      </button>;
    })}
    {ordered.length > limit && <button type="button" className="text-button" onClick={more}>Show more entries · {ordered.length-limit} remaining</button>}
  </Panel>;
}

export function ClassifyDialog({ journal, logger, onClose }: { journal: Journal; logger: BusLogger; onClose: () => void }) {
  const [ids, setIds] = useState(() => new Set(journal.entries.map((e) => e.id)));
  const [kind, setKind] = useState<"ride" | "sighting" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function apply() {
    if (busy || !kind || !ids.size) return;
    setBusy(true);
    try {
      const count = await logger.classify(journal.id, ids, kind);
      toast(`Classified ${count} of ${ids.size}. Already classified entries were skipped.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not classify entries.");
      setBusy(false);
    }
  }
  return <Modal title="Classify entries" subtitle={`From “${journal.name}” · Only the selected unclassified entries will change.`} onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="button button-primary" disabled={!kind || !ids.size || busy} onClick={apply}>
        {kind ? `Confirm ${ids.size} as ${ids.size === 1 ? kind : kind + "s"}` : "Choose a type"}
      </button></>}>
    <label>Mark selected entries as
      <select value={kind ?? ""} onChange={(e) => setKind(e.target.value === "ride" ? "ride" : e.target.value === "sighting" ? "sighting" : null)}>
        <option value="">Choose a type</option><option value="ride">Rides · I travelled on these vehicles</option><option value="sighting">Sightings · I saw these vehicles</option>
      </select>
    </label>
    <div className="review-entries"><span>{ids.size} of {journal.entries.length} selected</span><button type="button" className="text-button" onClick={() => setIds(ids.size ? new Set() : new Set(journal.entries.map((e) => e.id)))}>{ids.size ? "Clear selection" : "Select all"}</button></div>
    <div className="radio-list">{journal.entries.map((e) => <label key={e.id} className="radio-row">
      <input type="checkbox" checked={ids.has(e.id)} onChange={(event) => {
        const next = new Set(ids);
        if (event.target.checked) next.add(e.id); else next.delete(e.id);
        setIds(next);
      }} />
      <span>{e.garageNumber ? vehicleLabel(e) + (e.lineNumber ? " · " + e.lineNumber : "") : unnumberedTitle(e)}<small className="ride-clock">{stationSummary(e)}</small></span>
      <small className="mono muted">{e.dateOfSighting} {e.timeOfSighting}</small>
    </label>)}</div>
    {error && <p role="alert" className="form-error">{error}</p>}
  </Modal>;
}

function FleetCard({ showCity, garage, entries, onClick }: { showCity: boolean; garage: string; entries: JournalEntry[]; onClick: () => void }) {
  const latest = entries[0];
  const bg = latest.networkId === "belgrade";
  if (!latest.garageNumber.trim()) return <Panel onClick={onClick} className="fleet-card line-entry">
    <div className="fleet-main">
      <small className="mode-name">{[showCity && cityName(latest.networkId || "novi_sad"),modeLabel(latest.mode || "bus"),
        kindLabels[latest.entryKind ?? "unknown"]].filter(Boolean).join(" · ")}</small>
      <div className="fleet-title"><b>{unnumberedTitle(latest)}</b></div>
      <small className="muted">{[latest.busModel, latest.busSize, stationSummary(latest) || latest.mode !== "bg_voz" && latest.lineTitle].filter(Boolean).join(" · ")}</small>
    </div>
    <div className="fleet-count mono"><small>{latest.dateOfSighting}</small><small className="muted">{latest.timeOfSighting}</small></div>
  </Panel>;
  const title = bg ? latest.garageNumber : garage;
  const model = modelOf(latest);
  const lines = [...new Set(entries.map((e) => e.lineNumber).filter((l) => l.trim()))];
  return <Panel onClick={onClick} className="fleet-card">
    <BusLogo garage={garage} model={model} />
    <div className="fleet-main">
      {(bg || showCity) && <small className="mode-name">{[showCity && cityName(latest.networkId || "novi_sad"),bg && modeLabel(latest.mode),latest.operatorId].filter(Boolean).join(" · ")}</small>}
      <div className="fleet-title"><b className="mono">{title}</b>{latest.mode !== "bg_voz" && lines.slice(0, 3).map((l) => <Tag key={l}>{l}</Tag>)}{lines.length > 3 && <small className="mono muted">+{lines.length - 3}</small>}</div>
      {latest.mode === "bg_voz" && <small>{latest.lineTitle}</small>}
      <small className="muted">{[model, latest.busSize].filter((v) => v.trim()).join(" · ") || "Unknown model"}</small>
      {stationSummary(latest) && <small className="ride-station-summary">{stationSummary(latest)}</small>}
    </div>
    <div className="fleet-count"><b className={`mono${entries.length > 1 ? " accent" : ""}`}>{entries.length}×</b><small className="mono muted">{latest.dateOfSighting}</small></div>
  </Panel>;
}

function BusDetail({ garage, entries, collection, total, onClear, onBack, onEdit, onLog }: { collection: string; total: number; onClear: () => void; garage: string; entries: JournalEntry[]; onBack: () => void; onEdit: (e: JournalEntry) => void; onLog: () => void }) {
  const sorted = [...entries].sort((a, b) => sightingSortKey(b).localeCompare(sightingSortKey(a)));
  const latest = sorted[0];
  if (!latest.garageNumber.trim()) {
    const stations = stationSummary(latest);
    return <>
      <ScreenHeader title={unnumberedTitle(latest)} subtitle={collection}>
        <IconButton icon="back" label="Back" onClick={onBack} />
      </ScreenHeader>
      <Panel className="line-history">
        <strong>{[cityName(latest.networkId || "novi_sad"), modeLabel(latest.mode || "bus"), latest.operatorId].filter(Boolean).join(" · ")}</strong>
        {latest.lineTitle && latest.mode !== "bg_voz" && <p className="muted">{latest.lineTitle}</p>}
        <p>{[kindLabels[latest.entryKind ?? "unknown"],latest.dateOfSighting,latest.timeOfSighting,
          latest.exitTime && "Exit " + latest.exitTime + (latest.exitNextDay ? " (+1 day)" : "")].filter(Boolean).join(" · ")}</p>
        {stations && <p>{stations}</p>}
        {latest.serviceNumber && <p>Service {latest.serviceNumber}</p>}
        {(latest.busModel || latest.busSize) && <p>{[latest.busModel,latest.busSize].filter(Boolean).join(" · ")}</p>}
        <p className="small muted">{latest.mode === "bg_voz" ? "No train marking recorded." : "No garage number recorded."}</p>
        <div className="button-row">
          <button type="button" className="button button-primary history-row" onClick={() => onEdit(latest)}><Icon name="edit" size={16}/> Edit entry</button>
          {latest.lineNumber && <button type="button" className="button button-ghost" onClick={onLog}><Icon name="plus" size={16}/> Log this line again</button>}
        </div>
      </Panel>
    </>;
  }
  const lineCounts = [...entries.reduce((m, e) => (e.lineNumber.trim() ? m.set(e.lineNumber, (m.get(e.lineNumber) ?? 0) + 1) : m), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return <>
    <ScreenHeader title={`${garage.startsWith("BG ·") ? vehicleLabel(latest) : "Bus #" + garage}`} subtitle={collection}><IconButton icon="plus" label="Log this vehicle again" onClick={onLog} /><IconButton icon="back" label="Back" onClick={onBack} /></ScreenHeader>
    {total > entries.length && <div className="review-entries">
      <span>Showing {entries.length} of {total} entries</span>
      <button type="button" className="text-button" onClick={onClear}>Clear filters</button>
    </div>}
    <div className="detail-grid">
      <Panel highlighted>
        <div className="bus-hero"><BusLogo garage={garage} model={modelOf(latest)} size={56} /><div><h2>{modelOf(latest) || "Unknown model"}</h2><small className="muted">{latest.busSize || "Size not set"}</small></div>
          <div className="bus-hero-count"><strong className="mono">{entries.length}</strong><Eyebrow tone="muted">{entries.length === 1 ? "entry" : "entries"}</Eyebrow></div></div>
        <div className="hairline" />
        <KeyValueRow label="First entry" value={sorted[sorted.length - 1].dateOfSighting} />
        <KeyValueRow label="Last entry" value={latest.dateOfSighting} />
        {lineCounts.length > 0 && <><Eyebrow tone="muted">{latest.mode === "bg_voz" ? "Rail corridors" : "Lines on this vehicle"}</Eyebrow><PillRow>{lineCounts.map(([line, count]) => <Tag key={line}>{line} · {count}</Tag>)}</PillRow></>}
      </Panel>
      <div>
        <SectionLabel title="Entry history" />
        <Panel flush>{sorted.map((e) => <button type="button" key={e.id} className={`history-row${stationSummary(e) ? " with-stations" : ""}`} aria-label={[`Edit entry on ${e.dateOfSighting}`, e.timeOfSighting, kindLabels[e.entryKind ?? "unknown"], e.lineNumber && "line " + e.lineNumber, stationSummary(e)].filter(Boolean).join(", ")} onClick={() => onEdit(e)}>
          <span className="mono">{e.dateOfSighting}{e.serviceNumber && <small className="ride-clock">Service {e.serviceNumber}</small>}<small className="ride-clock">{kindLabels[e.entryKind ?? "unknown"]}</small>{e.timeOfSighting && <small className="ride-clock">{e.entryKind === "ride" ? "Boarded " : ""}{e.timeOfSighting}</small>}{e.exitTime && <small className="ride-clock">Exited {e.exitTime}{e.exitNextDay && " (+1 day)"}</small>}</span>{e.lineNumber && <Tag>{e.lineNumber}</Tag>}<span className="muted ride-detail">{e.lineTitle}</span><Icon name="edit" size={16} />{stationSummary(e) && <span className="ride-station-summary">{stationSummary(e)}</span>}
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
  const [target, setTarget] = useState("");
  const chosen = targets.find((t) => t.id === target);
  return <Modal title="Merge collection" subtitle={`Move all ${source.entries.length} entries from “${source.name}” into another collection, then remove “${source.name}”. Duplicate entries are skipped. Combining different network restrictions makes the destination mixed.`} onClose={onClose}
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
export function CreateJournalDialog({ logger, onClose, onCreated, requiredCity }: { requiredCity?: string; logger: BusLogger; onClose: () => void; onCreated: (journal: Journal) => void }) {
  const [name, setName] = useState("");
  const [network,setNetwork] = useState("");
  const [error, setError] = useState("");
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try { const journal = await logger.importJournal(await file.text()); toast("Collection imported"); onCreated(journal); }
    catch (reason) { setError(reason instanceof Error ? `Failed to read file: ${reason.message}` : "Failed to read file"); }
  }
  return <Modal title="New collection" subtitle="Rides are grouped into collections. Most people only need one." onClose={onClose}
    footer={<><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button type="submit" form="create-journal" className="button button-primary" disabled={!name.trim()}>Create</button></>}>
    <form id="create-journal" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void logger.createJournal(name,network).then(onCreated).catch((err) => setError(err.message)); }}>
      <label>Network<select value={network} onChange={e => setNetwork(e.target.value)}><option value="">Mixed</option>
        {logger.prefs.enabled.filter(n => requiredCity ? n === requiredCity : !logger.activeMode || logger.activeMode === "bus" || n === "belgrade").map(n => <option key={n} value={n}>{cityName(n)} only</option>)}</select></label>
      <label>Collection name<input value={name} maxLength={200} placeholder="My rides" onChange={(e) => setName(e.target.value)} /></label>
    </form>
    <p className="muted small">Or import an existing JSON export from the app.</p>
    <label className="button button-ghost button-block file-button"><Icon name="upload" size={16} /> Import from JSON<input type="file" accept="application/json,.json" onChange={importFile} /></label>
    {error && <p role="alert" className="form-error">{error}</p>}
  </Modal>;
}
