"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { BusLogger } from "../lib/useBusLogger";
import { NS, BG, cityName } from "../lib/identity";
import { modes, type LogDetail, type NetworkPreferences } from "../lib/networks";
import { offlineCatalog, refreshCatalog, bundledCatalog } from "../lib/transit";
import { IconButton, Modal, Panel, Pill, PillRow, SectionLabel, toast, unnumberedTitle } from "./ui";
import { useFleet } from "../lib/useFleet";
import { exportJournal } from "./Rides";

const choices = [{ cities:[NS], label:"Novi Sad" }, { cities:[BG], label:"Belgrade" }, { cities:[NS,BG], label:"Both cities" }];

const detailChoices = [
  ["minimum", "Minimum", "Line, make or model and vehicle size."],
  ["recommended", "Recommended", "Add the garage number for vehicle history and suggestions."],
  ["detailed", "Detailed", "Expand both times and exit station by default."],
] as const;

export function LogDetails({ value, onChange, disabled }: {
  value: LogDetail; onChange: (value: LogDetail) => void; disabled?: boolean;
}) {
  const name = useId();
  return <fieldset className="log-details" disabled={disabled}>
    <legend>Log details</legend>
    <p className="muted small">All levels start at the current time and suggest boarding stations.</p>
    {detailChoices.map(([level, label, hint]) => <label key={level}>
      <input type="radio" name={name} value={level} checked={level === value}
        aria-label={label} aria-describedby={name + level} onChange={() => onChange(level)} />
      <span>{label}<small id={name + level}>{hint}</small></span>
    </label>)}
  </fieldset>;
}

export function NetworkChoice({ logger, onDone }: { logger: BusLogger; onDone?: () => void }) {
  const p = logger.prefs;
  const [draft, setDraft] = useState(p);
  const value = onDone ? draft : p;
  const save = (v:NetworkPreferences) => logger.saveNetworks(v).then(onDone).catch(e => toast(e.message));
  const update = (patch:Partial<NetworkPreferences>) => {
    const next = {...value,...patch};
    if (!next.enabled.includes(next.defaultNetwork)) next.defaultNetwork = next.enabled[0];
    if (onDone) setDraft(next);
    else void save(next);
  };
  const body = <div className="stack-sm">
    <PillRow>{choices.map(({ cities, label }) => <Pill key={label} label={label}
      selected={cities.length === value.enabled.length && cities.every(c => value.enabled.includes(c))}
      onClick={() => update({enabled:cities})} />)}</PillRow>
    {onDone && <LogDetails value={value.logDetail} onChange={logDetail => update({logDetail})}/>}
    {value.enabled.length > 1 && <label>Default network<select value={value.defaultNetwork} onChange={e => update({defaultNetwork:e.target.value})}>
      {value.enabled.map(n => <option key={n} value={n}>{cityName(n)}</option>)}
    </select></label>}
    {value.enabled.includes(BG) && <label>Preferred mode in Belgrade<select value={value.preferredMode} onChange={e => update({preferredMode:e.target.value})}>
      {modes.map(([id,label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>}
    {!onDone && <>
      <p className="muted small">Hiding a city keeps its entries and sharing settings intact.</p>
      {value.enabled.map(n => <div className="stack-sm" key={n}>
        <label>{cityName(n)} collection<select value={value.defaults[n] || ""} onChange={e => update({ defaults:{ ...value.defaults,[n]:e.target.value } })}>
          <option value="">Use default collection</option>
          {logger.fullJournals.filter(j => !j.networkId || j.networkId === n).map(j => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select></label>
        <CatalogStatus networkId={n} />
      </div>)}
    </>}
  </div>;
  return onDone ? <Modal title="Where do you travel?" subtitle="Choose your cities. You can change this later in Settings."
    onClose={() => void save(value)} footer={<button type="button" className="button button-primary" onClick={() => void save(value)}>Continue</button>}>
    {body}
  </Modal> : <section><SectionLabel title="Transport networks" /><Panel>{body}</Panel></section>;
}

function CatalogStatus({networkId}:{networkId:string}) {
  const {catalog: fleet, status: fleetStatus, retry: refreshModels} = useFleet(networkId);
  const [status,setStatus] = useState("Checking offline stations…");
  useEffect(() => {
    let active = true;
    async function check() {
      const cached = await offlineCatalog(networkId);
      const catalog = cached || await bundledCatalog(networkId);
      if (active) setStatus("Stations · " + catalog.version);
    }
    void check().catch(() => { if (active) setStatus("Station catalog unavailable"); });
    return () => {active = false;};
  },[networkId]);
  return <div className="catalog-status small muted">{status}<br/>Fleet · {fleet.models.length} listings · {fleetStatus} · <button type="button" className="text-button" onClick={() => {
    refreshModels();
    refreshCatalog(networkId).then(c => setStatus("Updated · " + c.version)).catch(() => toast("Update unavailable. Keeping offline stations."));
  }}>Check for updates</button></div>;
}

export function Collections({logger}:{logger:BusLogger}) {
  const [review,setReview] = useState("");
  const active = logger.fullJournals.find(j => j.id === review);
  const [mode,setMode] = useState("bus");
  const [ids,setIds] = useState<string[]>([]);
  const [preview,setPreview] = useState(false);
  const items = active?.entries.filter(e => e.networkId !== BG) ?? [];
  const selected = items.filter(e => ids.includes(e.id));
  if (!logger.fullJournals.length) return null;
  return <section><SectionLabel title="Collection networks" /><Panel>
    <div className="stack">{logger.fullJournals.map(j => <div key={j.id}>
      <label>{j.name}<select value={j.networkId || ""} onChange={e => logger.restrict(j.id,e.target.value).catch(() => toast("Move entries from other cities before restricting this collection."))}>
        <option value="">Mixed</option><option value={NS}>Novi Sad only</option><option value={BG}>Belgrade only</option>
      </select></label>
      {!j.networkId && logger.prefs.enabled.includes(BG) && j.entries.some(e => e.networkId !== BG) &&
        <button className="text-button" onClick={() => {setIds([]); setReview(j.id); setPreview(false);}}>Reassign older entries to Belgrade</button>}
    </div>)}</div>
  </Panel>
  {active && <Modal title={preview ? "Confirm reassignment" : "Select older entries"} subtitle={active.name} onClose={() => setReview("")}
    footer={<><button className="button button-ghost" onClick={() => preview ? setPreview(false) : setReview("")}>{preview ? "Back" : "Cancel"}</button>
      <button className="button button-primary" disabled={!selected.length} onClick={() => {
        if (!preview) return setPreview(true);
        // Keep a full pre-change copy including legacy station snapshots.
        exportJournal(active);
        void logger.reassign(selected,mode).then(() => {setReview(""); toast("Entries reassigned");}).catch(e => toast(e.message));
      }}>{preview ? "Export backup and move" : "Preview"} ({selected.length})</button></>}>
    {preview ? <p className="notice warning">Move to Belgrade · {modes.find(([id]) => mode === id)?.[1]}. This clears Novi Sad station links on {selected.filter(e => e.boardingStation || e.exitStation).length} entries. Check line names after moving.</p>
      : <><label>Mode<select value={mode} onChange={e => setMode(e.target.value)}>{modes.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <button className="text-button" onClick={() => setIds(ids.length === items.length ? [] : items.map(e => e.id))}>{ids.length === items.length ? "Clear selection" : "Select all"}</button></>}
    {(preview ? selected : items).map(e => <label key={e.id} className="toggle">
      {!preview && <input type="checkbox" checked={ids.includes(e.id)} onChange={v => setIds(v.target.checked ? [...ids,e.id] : ids.filter(i => i !== e.id))}/>}
      <span>{e.garageNumber ? "#" + e.garageNumber + " · " + e.lineNumber : unnumberedTitle(e)} {e.lineTitle}<small>{e.dateOfSighting} {e.timeOfSighting}</small></span>
    </label>)}
  </Modal>}</section>;
}

export function BelgradePresets({logger}:{logger:BusLogger}) {
  const p = logger.prefs;
  const {catalog} = useFleet(BG);
  const [number,setNumber] = useState(""), [title,setTitle] = useState(""), [model,setModel] = useState("");
  const duplicate = [...catalog.models.map(m => m.name),...p.models].some(m => m.toUpperCase() === model.trim().toUpperCase());
  const save = (patch: Partial<NetworkPreferences>) => logger.saveNetworks({...p,...patch}).catch(e => toast(e.message));
  return <section><SectionLabel title="Belgrade presets"/><Panel><div className="stack-sm">
    {p.lines.map((l,i) => <button className="text-button" key={i} onClick={() => save({lines:p.lines.filter((_,k) => i !== k)})}>Remove {l.number} · {l.title}</button>)}
    <label>Line<input value={number} maxLength={50} onChange={e => setNumber(e.target.value)}/></label>
    <label>Line name<input value={title} maxLength={300} onChange={e => setTitle(e.target.value)}/></label>
    <button className="button button-ghost" disabled={!number.trim() || !title.trim()} onClick={() => {void save({lines:[...p.lines,{number:number.trim(),title:title.trim()}]});setNumber("");setTitle("");}}>Add line</button>
    <PersonalModels city={BG} names={p.models} save={models => logger.saveNetworks({...p,models})}/>
    <label>Model<input value={model} maxLength={200} onChange={e => setModel(e.target.value)}/></label>
    {duplicate && <small className="muted">This model is already listed.</small>}
    <button className="button button-ghost" disabled={!model.trim() || duplicate} onClick={() => {void save({models:[...new Set([...p.models,model.trim()])]}); setModel("");}}>Add model</button>
  </div></Panel></section>;
}

/** Keep Undo in the deleted preset's position. The account-keyed parent
 * discards the pending removal when the session changes. */
export function PersonalModels({city,names,save,defaults=[]}:{
  city:string; names:string[]; save:(names:string[]) => Promise<unknown>; defaults?:string[];
}) {
  const [removed,setRemoved] = useState<{name:string; index:number; keyboard:boolean}>();
  const undoButton = useRef<HTMLButtonElement>(null);
  const [busy,setBusy] = useState(false);
  const [paused,setPaused] = useState(false);
  const visible = names.filter(name => !defaults.includes(name));
  const canUndo = removed && !names.some(n => n.trim().toUpperCase() === removed.name.trim().toUpperCase());

  useEffect(() => {
    // Replace the vanished keyboard target without stealing focus after a slow sync.
    if (canUndo && removed?.keyboard && document.activeElement === document.body) undoButton.current?.focus();
  },[canUndo,removed]);

  useEffect(() => {
    if (!removed || paused || busy) return;
    const timer = setTimeout(() => setRemoved(undefined),10000);
    return () => clearTimeout(timer);
  },[removed,paused,busy]);

  async function update(next:string[], deletion?:typeof removed) {
    if (busy) return;
    setBusy(true);
    try {
      await save(next);
      setPaused(false);
      setRemoved(deletion);
      if (!deletion) toast("Model restored to " + cityName(city));
    } catch (err) { toast(err instanceof Error ? err.message : "Unable to update models"); }
    finally { setBusy(false); }
  }
  const rows = visible.map(name => <div className="preset-row" key={"model:" + name}>
    <span>{name}</span><IconButton icon="trash" label={"Delete " + name}
      onClick={() => update(names.filter(n => n !== name),{
        name,index:names.indexOf(name),keyboard:!!document.activeElement?.matches(":focus-visible")
      })}/>
  </div>);
  if (canUndo) {
    const index = names.slice(0,removed.index).filter(n => !defaults.includes(n)).length;
    rows.splice(index,0,<div key="undo" className="preset-row personal-undo" role="status"
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <span>Removed {removed.name} from {cityName(city)}</span>
      <button ref={undoButton} className="text-button" type="button" disabled={busy} onClick={() => {
        // Reinsert into the latest list, preserving unrelated edits and synced models.
        const restored = [...names];
        restored.splice(removed.index,0,removed.name);
        void update(restored);
      }}>Undo</button>
    </div>);
  }
  return rows.length ? <div className="personal-models">{rows}</div> : <p className="empty-row">No personal models for {cityName(city)} yet.</p>;
}
