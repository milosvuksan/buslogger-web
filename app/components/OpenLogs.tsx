"use client";

import { useState } from "react";
import { dayNumber, durationLabel, todayIso } from "../lib/analytics";
import { cityName, NS, vehicleLabel } from "../lib/identity";
import { currentRideTime, earlierExit, normalizeRideTime, sightingSortKey } from "../lib/store";
import { stationLabel } from "../lib/transit";
import type { JournalEntry, RideStationSelection } from "../lib/types";
import type { BusLogger } from "../lib/useBusLogger";
import { RideTimeField } from "./RideDialog";
import StationField from "./StationField";
import { Eyebrow, Modal, Panel, toast } from "./ui";

type OpenLog = { journalId: string; entry: JournalEntry };

function heading(entry: JournalEntry) {
  return [entry.lineNumber && entry.garageNumber && "Line " + entry.lineNumber, vehicleLabel(entry)].filter(Boolean).join(" · ");
}

export default function OpenLogs({ logger }: { logger: BusLogger }) {
  const [closing, setClosing] = useState<OpenLog>();
  const [expanded, setExpanded] = useState(false);
  const logs = logger.fullJournals.flatMap(j => j.entries.filter(e => e.isOpen).map(entry => ({ journalId: j.id, entry })))
    .sort((a, b) => sightingSortKey(b.entry).localeCompare(sightingSortKey(a.entry)));
  return <>
    {(expanded ? logs : logs.slice(0, 1)).map(log => {
      const e = log.entry;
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
  const [nextDay, setNextDay] = useState(yesterday);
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
    <RideTimeField required label="Exit time" value={exitTime} onChange={setExitTime} />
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
