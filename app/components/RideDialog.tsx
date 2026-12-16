"use client";

import { FormEvent, useMemo, useState } from "react";
import { durationLabel, sanitizeGarageNumber, todayIso } from "../lib/analytics";
import type { BusLogger } from "../lib/useBusLogger";
import { canKeepOpen, currentRideTime, earlierExit, normalizeRideTime, sightingSortKey, vehicleHistory } from "../lib/store";
import StationField from "./StationField";
import type { EntryKind, JournalEntry, RideStationSelection } from "../lib/types";
import belgrade from "../../public/network/belgrade/lines.json";
import { NS, BG, cityName, groupKey, vehicleLabel } from "../lib/identity";
import { useFleet } from "../lib/useFleet";
import { fleetVehicle, vehicleSuggestions, modelOptions } from "../lib/fleet-catalog";
import { DEFAULT_MODELS } from "../lib/defaults";
import { modes } from "../lib/networks";
import type { LineOption } from "../lib/types";
import { Icon, Modal, toast, unnumberedTitle } from "./ui";
import { canTransfer } from "../lib/transfer";
import "./ride-editor.css";

type Draft = Omit<JournalEntry, "id">;
type Transfer = { draft: Draft; active: JournalEntry[]; previous: JournalEntry };

function legTitle(ride: Draft) {
  return [ride.lineNumber && (ride.mode === "bg_voz" ? ride.lineNumber : "Line " + ride.lineNumber),
    ride.garageNumber && "#" + ride.garageNumber, cityName(ride.networkId || NS), ride.timeOfSighting]
    .filter(Boolean).join(" · ");
}

export type RidePrefill = { entryKind?: "sighting"; busSize?:string; busModel?:string; networkId?:string; mode?:string; operatorId?:string; routeId?:string; garageNumber?: string; lineNumber?: string; lineTitle?: string; boardingStation?: RideStationSelection };

type Props = {
  prefill?: RidePrefill;
  logger: BusLogger;
  journalId: string;
  entry?: JournalEntry;
  initialGarage?: string;
  onClose: () => void;
  onDeleted?: () => void;
  onMoved?: (journalId: string, garageNumber: string) => void;
};

/** The preference controls disclosure. Editing and collapsing never discard field values. */
export default function RideDialog({ logger, journalId: initialJournal, entry, initialGarage, prefill, onClose, onDeleted, onMoved }: Props) {
  // Capture the level once so a sync cannot rearrange an open form.
  const [detail] = useState(logger.prefs.logDetail);
  const [baseRevision] = useState(() => entry ? logger.entryRevision(entry.id) : 0);
  const [journalId, setJournalId] = useState(initialJournal);
  const [networkId,setNetwork] = useState(entry ? entry.networkId || NS : prefill?.networkId || logger.activeNetwork);
  const bg = networkId === BG;
  const [mode,setMode] = useState(entry ? entry.mode || "bus" : bg ? prefill?.mode || logger.prefs.preferredMode : "bus");
  const rail = mode === "bg_voz";
  const [operator,setOperator] = useState<string | undefined>(entry?.operatorId ?? prefill?.operatorId);
  const [service,setService] = useState(entry?.serviceNumber || "");
  const lineOptions: LineOption[] = bg ? [...belgrade.lines.filter(l => l.mode === mode),...logger.prefs.lines] : logger.lineOptions;
  const {catalog} = useFleet(networkId);
  const personal = bg ? logger.prefs.models : logger.busModels.filter(m => !DEFAULT_MODELS.includes(m));
  const busModels = modelOptions(catalog,mode,personal);
  const [adding,setAdding] = useState(false);
  const targets = logger.fullJournals.filter(j => !j.networkId || j.networkId === networkId);
  const [garageNumber, setGarage] = useState(entry?.garageNumber ?? prefill?.garageNumber ?? initialGarage ?? "");
  const [lineNumber, setLine] = useState(entry?.lineNumber ?? prefill?.lineNumber ?? "");
  const [lineTitle, setLineTitle] = useState(entry?.lineTitle ?? prefill?.lineTitle ?? "");
  const [titleEdited, setTitleEdited] = useState(() => Boolean(entry?.lineTitle &&
    !lineOptions.some((o) => o.number.toLowerCase() === entry.lineNumber.toLowerCase() && o.title === entry.lineTitle)));
  const [entryKind, setKind] = useState<EntryKind>(entry ? entry.entryKind ?? "unknown" : prefill?.entryKind ?? "ride");
  const [saving, setSaving] = useState(false);
  // Undefined means untouched. A deliberate blank remains blank even when the garage number changes.
  const [manualModel, setModel] = useState<string | undefined>(entry?.busModel ?? prefill?.busModel);
  const [manualSize, setSize] = useState<string | undefined>(entry?.busSize);
  const record = !rail ? fleetVehicle(catalog,mode,garageNumber,operator) : undefined;
  const operatorId = !bg ? "" : rail ? "Srbijavoz" : (operator ?? record?.operatorId ?? "").trim();
  const allEntries = useMemo(() => logger.fullJournals.flatMap(j => j.entries),[logger.fullJournals]);
  const history = useMemo(() => vehicleHistory(entry ? allEntries.filter(e => e.id !== entry.id) : allEntries, garageNumber,{networkId,mode,operatorId}), [allEntries, entry, garageNumber,networkId,mode,operatorId]);
  const garages = useMemo(() => Array.from(new Set(allEntries.filter(e => (e.networkId || NS) === networkId && (e.mode || "bus") === mode &&
    (!operatorId || e.operatorId === operatorId)).map(e => e.garageNumber).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [allEntries,networkId,mode,operatorId]);
  const {busModel,busSize,modelSource,sizeSource,automaticModel,automaticSize} = vehicleSuggestions({
    catalog,mode,operatorId,record,history,personal,entry,model:manualModel,size:manualSize,
    guide:prefill?.networkId === networkId && prefill.mode === mode ? prefill : undefined,
  });
  const canAdd = busModel.trim() && !busModels.some(m => m.toUpperCase() === busModel.trim().toUpperCase());
  async function rememberModel() {
    if (!canAdd || adding) return;
    setAdding(true);
    try {
      if (bg) await logger.saveNetworks({...logger.prefs,models:[...personal,busModel.trim()]});
      else await logger.saveBusModels([...logger.busModels,busModel.trim()]);
      toast("Added to your " + cityName(networkId) + " models");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save model"); }
    finally { setAdding(false); }
  }
  const [startedToday] = useState(todayIso);
  const [dateOfSighting, setDate] = useState(entry?.dateOfSighting ?? startedToday);
  const [timeOfSighting, setBoardingTime] = useState(() => entry ? entry.timeOfSighting ?? "" : currentRideTime());
  const [keepOpen, setKeepOpen] = useState(entry ? !!entry.isOpen : true);
  const [exitTime, setExitTime] = useState(entry?.exitTime ?? "");
  const [exitNextDay, setExitNextDay] = useState(entry?.exitNextDay ?? false);
  const canConfirmOvernight = earlierExit(timeOfSighting, exitTime);
  const duration = durationLabel(timeOfSighting, exitTime, exitNextDay);
  const [boardingStation, setBoardingStation] = useState<RideStationSelection | null>(entry?.boardingStation ?? prefill?.boardingStation ?? null);
  const [exitStation, setExitStation] = useState<RideStationSelection | null>(entry?.exitStation ?? null);
  const [boardingTouched, setBoardingTouched] = useState(false);
  const [exitTouched, setExitTouched] = useState(false);
  const [boardingTimeTouched, setBoardingTimeTouched] = useState(false);
  const [exitTimeTouched, setExitTimeTouched] = useState(false);
  const [error, setError] = useState("");
  const invalidTimes = normalizeRideTime(timeOfSighting) === null || normalizeRideTime(exitTime) === null;
  const reversed = boardingStation?.routeVariantId && boardingStation.routeVariantId === exitStation?.routeVariantId && boardingStation.catalogVersion === exitStation.catalogVersion && boardingStation.sequence != null && exitStation.sequence != null && exitStation.sequence < boardingStation.sequence;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [transfer, setTransfer] = useState<Transfer>();
  const savedKind = entry?.entryKind === "sighting" ? "sighting" : entry?.entryKind === "ride" ? "ride" : "entry";
  const editing = entry !== undefined;
  const [showGarage] = useState(() => detail !== "minimum" || Boolean(garageNumber.trim()));
  const [showExtras, setShowExtras] = useState(() => Boolean(service || operator || (entry && lineTitle)));
  const [showJourney, setShowJourney] = useState(() => detail === "detailed" ||
    Boolean(entry && (timeOfSighting || exitTime || exitNextDay || boardingStation || exitStation)));
  const openEligible = (entry ? !!entry.isOpen : dateOfSighting === startedToday) &&
    canKeepOpen({ entryKind, timeOfSighting, exitTime, exitStation });
  const isOpen = openEligible && keepOpen;
  const legacyRail = rail && entry?.mode === "bg_voz" && !entry.lineNumber.trim() && !entry.garageNumber.trim();
  const needsIdentifier = !legacyRail && !lineNumber.trim() && !garageNumber.trim();
  const missing = rail ? "Choose a corridor or enter a train marking." : "Enter a line or garage number.";
  const cannotSave = Boolean(saving || needsIdentifier || !dateOfSighting || invalidTimes);

  function changeScope(next:string, newMode:string) {
    const allowed = logger.fullJournals.filter(j => !j.networkId || j.networkId === next);
    if (!allowed.length) return setError("Create a mixed collection or one for " + cityName(next) + " first.");
    if ((garageNumber || lineNumber || boardingStation || exitStation || manualModel || manualSize || service || operator) &&
      !window.confirm("Clear the vehicle, line and station details for this change? Your date and times will stay.")) return;
    setNetwork(next); setMode(newMode); setGarage(""); setOperator(undefined); setService(""); setModel(undefined); setSize(undefined);
    setLine(""); setLineTitle(""); setTitleEdited(false); setBoardingStation(null); setExitStation(null); setBoardingTouched(true); setExitTouched(true); setError("");
    if (!allowed.some(j => j.id === journalId)) setJournalId(allowed.find(j => j.id === logger.prefs.defaults[next])?.id || allowed[0].id);
  }

  function pickLine(value: string) {
    setLine(value);
    const match = lineOptions.find((o) => o.number.toLowerCase() === value.trim().toLowerCase());
    if (!titleEdited) setLineTitle(match?.title ?? "");
  }

  function pickLineTitle(value: string) {
    setTitleEdited(true);
    setLineTitle(value);
    const match = lineOptions.find((o) => o.title.toLowerCase() === value.trim().toLowerCase());
    if (match && !lineNumber) setLine(match.number);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (cannotSave) return;
    const match = lineOptions.find(l => l.number.toUpperCase() === lineNumber.trim().toUpperCase());
    const value: Draft = {
      networkId,mode,operatorId,vehicleId:record?.vehicleId || (entry && entry.networkId === networkId && entry.mode === mode &&
        entry.garageNumber === garageNumber && entry.operatorId === operatorId ? entry.vehicleId || "" : ""),
      serviceNumber:rail ? service.trim() : "", routeId:(prefill?.networkId === networkId && prefill?.mode === mode && prefill?.lineNumber === lineNumber && prefill.routeId) || (entry?.networkId === networkId && entry.mode === mode && entry.lineNumber === lineNumber && entry.routeId) || match?.routeId || "",
      ...(entryKind !== "unknown" || entry?.entryKind !== undefined || !editing ? { entryKind } : {}),
      garageNumber:garageNumber.trim(), lineNumber: lineNumber.trim(), lineTitle: lineTitle.trim(), busModel: busModel.trim(), busSize, dateOfSighting,
      ...(isOpen || entry?.isOpen !== undefined ? { isOpen } : {}),
      ...(entry?.timeOfSighting !== undefined || boardingTimeTouched || !editing ? { timeOfSighting: normalizeRideTime(timeOfSighting)! } : {}),
      ...(entry?.exitTime !== undefined || exitTimeTouched || !editing ? { exitTime: normalizeRideTime(exitTime)! } : {}),
      ...(entry?.exitNextDay !== undefined || exitNextDay ? { exitNextDay } : {}),
      ...(entry?.boardingStation !== undefined || boardingTouched || !editing ? { boardingStation } : {}),
      ...(entry?.exitStation !== undefined || exitTouched || !editing ? { exitStation } : {}),
    };
    if (!editing && value.isOpen) {
      const active = allEntries.filter(e => e.isOpen).sort((a,b) => sightingSortKey(b).localeCompare(sightingSortKey(a)));
      if (active.length) {
        setTransfer({ draft: value, active, previous: active[0] });
        return;
      }
    }
    void save(value);
  }

  async function save(value: Draft, previous?: JournalEntry) {
    if (saving) return;
    setSaving(true);
    try {
      if (editing) {
        await logger.updateEntry(journalId, { ...value, id: entry.id }, entry, baseRevision);
        const target = groupKey({...value, id:entry.id});
        if (journalId !== initialJournal || target !== groupKey(entry)) onMoved?.(journalId, target);
        toast("Entry updated");
      } else {
        await logger.addEntry(journalId, value, previous);
        toast(previous ? "Transferred at " + value.timeOfSighting :
          value.isOpen ? "Log open · Close it when you get off" : rail ? "BG Voz logged" :
          value.garageNumber ? "Vehicle " + value.garageNumber + " logged" : "Line " + value.lineNumber + " logged");
      }
      onClose();
    } catch (reason) {
      setTransfer(undefined);
      setSaving(false);
      setError(reason instanceof Error ? reason.message : "Could not save this entry.");
    }
  }

  if (transfer) {
    const { active, previous, draft } = transfer;
    const eligible = canTransfer(previous, draft);
    const back = () => { if (!saving) setTransfer(undefined); };
    return <Modal title="Transfer to a new ride?" onClose={back}
      footer={<button type="button" className="button button-ghost" disabled={saving} onClick={back}>Back to entry</button>}>
      {active.length > 1 && <label>Transfer from
        <select value={previous.id} disabled={saving} onChange={e => {
          const selected = active.find(ride => ride.id === e.target.value);
          if (selected) setTransfer({ ...transfer, previous: selected });
        }}>{active.map(ride => <option key={ride.id} value={ride.id}>{ride.dateOfSighting} · {legTitle(ride)}</option>)}</select>
      </label>}
      <div className="transfer-legs" aria-live="polite">
        <div><span>Open ride · {previous.dateOfSighting}</span><strong>{legTitle(previous)}</strong></div>
        <div><span>New ride · {draft.dateOfSighting}</span><strong>{legTitle(draft)}</strong></div>
        <p>{eligible ? <>Transfer ends the selected ride at {draft.timeOfSighting} without adding an exit stop.
          {previous.timeOfSighting === draft.timeOfSighting && " Both start together, so the first ride will have no duration."}
          {active.length > 1 && " Other rides stay open."}</> :
          previous.dateOfSighting !== draft.dateOfSighting ? "The dates differ. Close the old ride separately to confirm the exit day." :
          "The new ride starts too early. Change the boarding time or keep the rides open."}</p>
      </div>
      <button className="button button-primary" disabled={!eligible || saving} onClick={() => save(draft, previous)}>Transfer</button>
      <button className="button button-ghost" disabled={saving} onClick={() => save(draft)}>Keep {active.length === 1 ? "both" : "all"} open</button>
    </Modal>;
  }

  if (confirmDelete && entry) {
    const cancel = () => { if (!saving) setConfirmDelete(false); };
    return <Modal eyebrow="Logbook" title={"Delete " + savedKind + "?"} onClose={cancel}
      footer={<>
        <button type="button" className="button button-ghost" disabled={saving} onClick={cancel}>Cancel</button>
        <button type="button" className="button button-danger" disabled={saving} onClick={async () => {
          setSaving(true);
          try {
            const undo = await logger.deleteEntry(entry);
            const label = savedKind[0].toUpperCase() + savedKind.slice(1);
            toast(label + " deleted", { label:"Undo", onClick:() => {
              void undo().then(() => toast(label + " restored")).catch(e => toast(e.message || "Could not restore the entry."));
            } });
            onDeleted?.();
            onClose();
          } catch (e) {
            setSaving(false);
            setConfirmDelete(false);
            setError(e instanceof Error ? e.message : "Could not delete");
          }
        }}>Delete {savedKind}</button>
      </>}>
      <p>{entry.garageNumber ? vehicleLabel(entry) : unnumberedTitle(entry)} on {entry.dateOfSighting}.</p>
      <p className="muted">This removes the {savedKind} from your logbook and stats.{logger.session && " The deletion syncs to your other devices."}</p>
    </Modal>;
  }

  const garageField = <label>{rail ? "Train marking (optional)" : "Garage number"}
        <input value={garageNumber} inputMode={bg ? "text" : "numeric"} list="garage-numbers" maxLength={50} autoComplete="off" placeholder={rail ? "412-086" : bg ? "Vehicle number" : "e.g. 1247"}
          onChange={(e) => setGarage(bg ? e.target.value : sanitizeGarageNumber(e.target.value))} />
      </label>;
  const extras = <details className="wide ride-extras" open={showExtras} onToggle={e => setShowExtras(e.currentTarget.open)}>
    <summary>
      {[
        !showGarage && (rail ? "Train marking" : "Garage number"),
        bg && (rail ? "Service number" : "Operator"),
        "Line name"
      ].filter(Boolean).join(" · ")}
    </summary>
    <div className="form-grid">
      {!showGarage && garageField}
      {bg && (rail ? <label className={showGarage ? "wide" : undefined}>Service number (optional)<input value={service} maxLength={50} onChange={e => setService(e.target.value)}/></label> :
        <label className={showGarage ? "wide" : undefined}>Operator<input value={operator ?? record?.operatorId ?? ""} maxLength={100} placeholder="Unknown" list="operators" onChange={e => setOperator(e.target.value)}/></label>)}
      <datalist id="operators">{[...new Set(catalog.models.filter(m => m.mode === mode && m.operatorId).map(m => m.operatorId))].map(o => <option key={o} value={o}/>)}</datalist>
      <label className="wide">Line name
        <input value={lineTitle} list="line-titles" maxLength={300} autoComplete="off" placeholder="Pick a line or type a name" onChange={(e) => pickLineTitle(e.target.value)} />
      </label>
    </div>
  </details>;
  // Closed details still mount their children. Don't mount the location picker until requested.
  const boardNearLine = !editing && (detail !== "minimum" || Boolean(prefill?.boardingStation && boardingStation));
  const boardingField = <StationField suggestClosest={!editing} networkId={networkId} transportMode={mode} endpoint={entryKind === "sighting" ? "sighting" : "boarding"} lineNumber={lineNumber}
        preferredVariantId={exitStation?.routeVariantId ?? undefined} value={boardingStation} onChange={(value) => { setBoardingStation(value); setBoardingTouched(true); }} />;
  const journey = <details className="wide ride-journey" open={showJourney} onToggle={e => setShowJourney(e.currentTarget.open)}>
    <summary>{entryKind === "sighting" ? "Sighting time and station" : "Times and stations"}</summary>
    <div className="form-grid">
      <label className="wide">Date
        <input type="date" required value={dateOfSighting} max="2100-12-31" onChange={(e) => setDate(e.target.value)} />
      </label>
      <RideTimeField label={entryKind === "sighting" ? "Sighting time" : "Boarding time"} value={timeOfSighting} onChange={(value) => { setBoardingTime(value); setBoardingTimeTouched(true); if (!earlierExit(value, exitTime)) setExitNextDay(false); }} />
      {!boardNearLine && showJourney && boardingField}
      {(entryKind !== "sighting" || exitTime || exitStation) && <>
      <RideTimeField label="Exit time" value={exitTime} onChange={(value) => { setExitTime(value); setExitTimeTouched(true); if (!earlierExit(timeOfSighting, value)) setExitNextDay(false); }} />
      {entryKind !== "sighting" && canConfirmOvernight && <label className="toggle wide">
        <input type="checkbox" aria-label="Exit next day" aria-describedby="overnight-note" checked={exitNextDay} onChange={(event) => setExitNextDay(event.target.checked)} />
        <span>Exit next day<small id="overnight-note" className="muted">The exit time is earlier than boarding. You can save without confirming, but duration will be excluded.</small></span>
      </label>}
      {entryKind !== "sighting" && exitNextDay && !canConfirmOvernight && <p className="wide muted small">This entry is marked overnight. Check both times to include it in duration totals.</p>}
      {entryKind !== "sighting" && duration && <p role="status" className="wide ride-duration">Duration · {duration}</p>}
      {showJourney && <StationField networkId={networkId} transportMode={mode} endpoint="exit" lineNumber={lineNumber}
        preferredVariantId={boardingStation?.routeVariantId ?? undefined} boardingStation={boardingStation} value={exitStation} onChange={(value) => { setExitStation(value); setExitTouched(true); }} />}
      </>}
      {(boardingStation || exitStation) && <p className="wide muted small">Stations stay private and are kept when you change the line. Check the selected route or use All stations for detours.</p>}
      {reversed && <p className="wide notice warning">Exit appears before boarding in the unverified route order. Save to keep this order for a diversion or data error.</p>}
    </div>
  </details>;

  return <Modal eyebrow={"Logbook · " + detail} title={editing ? "Edit " + savedKind : "Log entry"}
    subtitle={legacyRail ? undefined : missing} onClose={onClose}
    footer={<>
      {editing && <button type="button" className="ride-delete" disabled={saving} aria-label={"Delete " + savedKind} onClick={() => setConfirmDelete(true)}>
        <Icon name="trash" size={17}/> Delete
      </button>}
      <button type="button" className="button button-ghost" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="submit" form="ride-form" className="button button-primary" disabled={cannotSave}>{editing ? "Save" : entryKind === "sighting" ? "Log sighting" : entryKind === "ride" ? "Log ride" : "Log entry"}</button></>}>
    <form id="ride-form" className="form-grid" data-log-detail={detail} onSubmit={submit}>
      <fieldset className="entry-kinds wide">
        <legend className="sr-only">Entry type</legend>
        {(["ride", "sighting", "unknown"] as const).map(kind => <label key={kind}>
          <input type="radio" name="entry-kind" checked={entryKind === kind} onChange={() => setKind(kind)} />
          {kind === "unknown" ? "Unclassified" : kind === "ride" ? "Ride" : "Sighting"}
        </label>)}
      </fieldset>
      {entry?.isOpen && entryKind !== "ride" && <p className="notice warning wide" role="status">
        Saving as {entryKind === "sighting" ? "a sighting" : "unclassified"} ends the open ride without adding an exit time.
      </p>}
      {logger.prefs.enabled.length > 1 && <label className={bg ? undefined : "wide"}>Network<select value={networkId} onChange={e => changeScope(e.target.value,e.target.value === BG ? logger.prefs.preferredMode : "bus")}>
        {logger.prefs.enabled.map(n => <option key={n} value={n}>{cityName(n)}</option>)}
      </select></label>}
      {bg && <label className={logger.prefs.enabled.length > 1 ? undefined : "wide"}>Transport mode<select value={mode} onChange={e => changeScope(networkId,e.target.value)}>
        {modes.map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>}
      {rail ? <label className={showGarage ? undefined : "wide"}>Rail corridor<select value={lineNumber} onChange={e => pickLine(e.target.value)}>
        <option value="">Unknown</option>
        {lineNumber && !lineOptions.some(l => l.number === lineNumber) && <option>{lineNumber}</option>}
        {lineOptions.map(l => <option key={l.number} value={l.number}>{l.title}</option>)}
      </select></label> : <label className={showGarage ? undefined : "wide"}>Line
        <input value={lineNumber} list="line-numbers" maxLength={50} autoComplete="off" placeholder="Line number" onChange={(e) => pickLine(e.target.value)} />
      </label>}
      {showGarage && garageField}
      {openEligible && <label className="toggle wide">
        <input type="checkbox" aria-label="Keep log open" checked={keepOpen} onChange={e => setKeepOpen(e.target.checked)} />
        <span>Keep log open<small className="muted">Boarded at {timeOfSighting}. Close from Overview or Logbook when you get off.</small></span>
      </label>}
      {!editing && !lineNumber && !lineTitle && history.lineNumber &&
        <button className="wide text-button" type="button" onClick={() => {
          pickLine(history.lineNumber);
          if (!titleEdited && history.lineTitle) setLineTitle(history.lineTitle);
        }}>Use previous line · {history.lineNumber} {history.lineTitle}</button>}
      <div className="wide vehicle-fields">
        <div>
          <label>Make / model
            <input value={busModel} list="bus-models" aria-describedby="model-source" maxLength={200} autoComplete="off" placeholder="e.g. Solaris" onChange={(e) => setModel(e.target.value)} />
          </label>
          <small id="model-source" role="status">{modelSource}</small>
          {manualModel !== undefined && automaticModel && <button type="button" className="text-button"
            onClick={() => setModel(undefined)} aria-label="Reset model to suggestion">Use suggested model · {automaticModel}</button>}
          {canAdd && <button type="button" className="text-button" disabled={adding} onClick={rememberModel}>Add to my {cityName(networkId)} models</button>}
        </div>
        {!rail && mode !== "tram" && <div>
          <label>Size
            <select value={busSize} aria-describedby="size-source" onChange={(e) => setSize(e.target.value)}>
              <option value="">Not set</option>
              {busSize && !catalog.sizes.includes(busSize) && <option>{busSize}</option>}
              {catalog.sizes.map(s => <option key={s} value={s}>{s === "Double" ? "Double · articulated" : s}</option>)}
            </select>
          </label>
          <small id="size-source" role="status">{sizeSource}</small>
          {manualSize !== undefined && automaticSize && <button type="button" className="text-button"
            onClick={() => setSize(undefined)} aria-label="Reset size to suggestion">Use suggested size · {automaticSize}</button>}
        </div>}
      </div>
      {boardNearLine && boardingField}
      {targets.length > 1 && <label className="wide">Collection
        <select value={journalId} onChange={(e) => setJournalId(e.target.value)}>{targets.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select>
      </label>}
      {detail === "detailed" ? journey : extras}
      {detail === "detailed" ? extras : journey}
      {error && <p role="alert" className="wide form-error">{error}</p>}
      <datalist id="garage-numbers">{garages.map((garage) => <option key={garage} value={garage} />)}</datalist>
      <datalist id="line-numbers">{lineOptions.map((o) => <option key={`${o.number}-${o.title}`} value={o.number}>{o.title}</option>)}</datalist>
      <datalist id="line-titles">{lineOptions.map((o) => <option key={`${o.number}-${o.title}`} value={o.title}>{o.number}</option>)}</datalist>
      <datalist id="bus-models">{busModels.map((m) => <option key={m} value={m} />)}</datalist>
    </form>
  </Modal>;
}


export function RideTimeField({ label, value, onChange, required = false }: { required?: boolean; label: string; value: string; onChange: (value: string) => void }) {
  return <div className="wide ride-time-field">
    <label>{label} {required ? "(local)" : "(local, optional)"}<input required={required} type="time" step="1" value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={normalizeRideTime(value) === null} /></label>
    <div className="button-row"><button type="button" className="text-button" onClick={() => onChange(currentRideTime())}>Set {label.toLowerCase()} to now</button>{!required && value && <button type="button" className="text-button" onClick={() => onChange("")}>Clear {label.toLowerCase()}</button>}</div>
    {!required && <small className="muted">Leave blank if unknown.</small>}
  </div>;
}
