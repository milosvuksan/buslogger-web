"use client";

import { useState, useEffect } from "react";
import { dayNumber, durationLabel, todayIso } from "../lib/analytics";
import { cityName, NS, vehicleLabel } from "../lib/identity";
import { currentRideTime, earlierExit, normalizeRideTime, sightingSortKey } from "../lib/store";
import { stationLabel } from "../lib/transit";
import type { JournalEntry, RideStationSelection } from "../lib/types";
import type { BusLogger } from "../lib/useBusLogger";
import { RideTimeField } from "./RideDialog";
import StationField from "./StationField";
import { modeLabel } from "../lib/fleet.js";
import RidePreview from "./RidePreview";
import { Eyebrow, Icon, Modal, Panel, toast } from "./ui";

export type OpenLog = { journalId: string; entry: JournalEntry };

function heading(entry: JournalEntry) {
  return [entry.lineNumber && entry.garageNumber && "Line " + entry.lineNumber, vehicleLabel(entry)].filter(Boolean).join(" · ");
}

export function LineBadge({entry}: {entry: JournalEntry}) {
  const line = entry.lineNumber.trim();
  const hue = (parseInt(line,10) || 3) % 6;
  return <span className={"line-badge line-hue-"+hue} title={line || modeLabel(entry.mode || "bus")}>
    {entry.mode==="bg_voz" ? "BG" : line || <Icon name={entry.entryKind==="sighting"?"eye":"bus"}/>}
  </span>;
}

function Elapsed({entry}: {entry:JournalEntry}) {
  const [now,setNow] = useState(currentRideTime);
  useEffect(() => {
    const timer = setInterval(() => setNow(currentRideTime()),30000);
    return () => clearInterval(timer);
  },[]);
  const start = entry.timeOfSighting;
  if (!start || entry.dateOfSighting!==todayIso() || earlierExit(start,now)) return entry.dateOfSighting;
  const mins = (time:string) => +time.slice(0,2)*60 + +time.slice(3,5);
  const total = mins(now)-mins(start);
  return total < 60 ? total+" min" : Math.floor(total/60)+"h "+total%60+"m";
}

function ActiveRide({entry:e, edit, close}: {entry:JournalEntry; edit:()=>void; close:()=>void}) {
  const from = e.boardingStation?.nameSnapshot;
  const title = e.lineTitle.split(/ → | - | – /);
  const target = title.length>1 ? title.at(-1) : "";
  const origin = from || title[0] || e.busModel || (e.lineNumber ? "Line "+e.lineNumber : vehicleLabel(e));
  return <section className="open-log dash-feature">
    <div className="dash-info">
      <div className="dash-live"><span className="dash-status"><Icon name="live" size={17}/> Ride in progress</span><Elapsed entry={e}/></div>
      <h2><LineBadge entry={e}/><span className="dash-destination">{origin}{target && origin!==target && <><Icon name="arrow" size={23}/>{target}</>}</span></h2>
      <div className="dash-facts">
        <span><Icon name="bus" size={16}/>{e.garageNumber?"#"+e.garageNumber:modeLabel(e.mode||"bus")}</span>
        <span><Icon name="pin" size={16}/>{cityName(e.networkId || NS)}</span>
        {e.timeOfSighting && <span><Icon name="clock" size={16}/> Boarded {e.timeOfSighting.slice(0,5)}</span>}
      </div>
      <div className="dash-actions">
        <button type="button" className="button button-primary" onClick={close}><Icon name="stop"/>Close log</button>
        <button type="button" className="dash-edit" onClick={edit}><Icon name="edit" size={16}/>Edit</button>
      </div>
    </div>
    {!!e.lineNumber && e.mode!=="bg_voz" && <RidePreview entry={e} onExit={close}/>}
  </section>;
}

export default function OpenLogs({ logger, feature, onEdit }: { logger: BusLogger; feature?:boolean; onEdit?:(log:OpenLog)=>void }) {
  const [closing, setClosing] = useState<OpenLog>();
  const [expanded, setExpanded] = useState(false);
  const logs = (feature ? logger.journals : logger.fullJournals).flatMap(j => j.entries.filter(e => e.isOpen).map(entry => ({ journalId: j.id, entry })))
    .sort((a, b) => sightingSortKey(b.entry).localeCompare(sightingSortKey(a.entry)));
  return <>
    {(expanded ? logs : logs.slice(0, 1)).map((log,index) => {
      const e = log.entry;
      if (feature && index===0 && onEdit) return <ActiveRide key={e.id} entry={e} edit={() => onEdit(log)} close={() => setClosing(log)}/>;
      return <Panel highlighted className="open-log" key={e.id}>
        <div>
          <Eyebrow tone="accent">Open log · {cityName(e.networkId || NS)}</Eyebrow>
          <strong>{heading(e)}</strong>
          <p className="muted small">{e.dateOfSighting} · {e.timeOfSighting}{e.boardingStation && " · " + stationLabel(e.boardingStation)}</p>
        </div>
        <button className="button button-primary" type="button" onClick={() => setClosing(log)}>Close log</button>
      </Panel>;
    })}
    {logs.length > 1 && <button type="button" className="text-button" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show latest only" : "Show all open logs (" + logs.length + ")"}</button>}
    {closing && <CloseLogDialog {...closing} logger={logger} onClose={() => setClosing(undefined)} />}
  </>;
}

function CloseLogDialog({ logger, journalId, entry, onClose }: OpenLog & { logger: BusLogger; onClose: () => void }) {
  const [revision] = useState(() => logger.entryRevision(entry.id));
  const [exitTime, setExitTime] = useState(() => currentRideTime());
  const [exitStation, setExitStation] = useState<RideStationSelection | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [today] = useState(todayIso);
  const yesterday = dayNumber(entry.dateOfSighting) === dayNumber(today)! - 1;
  const reversed = earlierExit(entry.timeOfSighting, exitTime);
  const [nextDay, setNextDay] = useState(false);
  const duration = durationLabel(entry.timeOfSighting || "", exitTime, reversed && nextDay);
  const normalized = normalizeRideTime(exitTime);

  async function save() {
    if (saving || !normalized) return;
    setSaving(true);
    try {
      await logger.updateEntry(journalId, {
        ...entry, exitTime: normalized, exitStation, exitNextDay: reversed && nextDay, isOpen: false,
      }, entry, revision);
      toast("Log closed");
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not close the log.");
      setSaving(false);
    }
  }

  return <Modal eyebrow={heading(entry)} title="Close log" onClose={onClose}
    subtitle={["Boarded " + entry.dateOfSighting + " at " + entry.timeOfSighting, entry.boardingStation && stationLabel(entry.boardingStation)].filter(Boolean).join(" · ")}
    footer={<>
      <button type="button" className="button button-ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="button button-primary" disabled={saving || !normalized} onClick={save}>Save exit</button>
    </>}>
    <RideTimeField required label="Exit time" value={exitTime} onChange={value => {
      setExitTime(value);
      if (!earlierExit(entry.timeOfSighting, value)) setNextDay(false);
    }} />
    {reversed && <label className="toggle">
      <input type="checkbox" checked={nextDay} onChange={e => setNextDay(e.target.checked)} />
      <span>Exit next day<small className="muted">Only confirm if this ride crossed midnight.</small></span>
    </label>}
    {entry.dateOfSighting !== today && !(yesterday && reversed) &&
      <p className="notice warning">Check the exit time. This log started on another date and durations cover rides under 24 hours.</p>}
    {duration && <p role="status" className="ride-duration">Duration · {duration}</p>}
    <StationField suggestClosest networkId={entry.networkId || NS} transportMode={entry.mode || "bus"}
      endpoint="exit" lineNumber={entry.lineNumber} preferredVariantId={entry.boardingStation?.routeVariantId ?? undefined}
      boardingStation={entry.boardingStation} value={exitStation} onChange={setExitStation} />
    {error && <p role="alert" className="form-error">{error}</p>}
  </Modal>;
}
