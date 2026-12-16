"use client";

import { useMemo, useState } from "react";
import { buildJourneyStats, durationLabel, longMonth, shortMonth } from "../lib/analytics";
import { vehicleKey } from "../lib/identity";
import { ridePatterns } from "../lib/ridePatterns";
import type { JournalEntry, Point } from "../lib/types";
import { ColumnChart, KeyValueRow, Modal, Panel, Pill, PillRow, RideRow } from "./ui";
import "./ride-stats.css";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function favorite(points: Point[], format = (name: string) => name) {
  const best = points.reduce((max, row) => Math.max(max, row.value), 0);
  if (!best) return "—";
  const leaders = points.filter(p => p.value === best);
  return (leaders.length === 1 ? format(leaders[0].label) : leaders.length + " tied") + " · " + best + "×";
}

function VehicleHistory({ entries, id, close }: { entries: JournalEntry[]; id: string; close: () => void }) {
  const [limit, setLimit] = useState(20);
  const history = useMemo(() => entries.filter(e => vehicleKey(e) === id)
    .sort((a,b) => (b.dateOfSighting + (b.timeOfSighting || "")).localeCompare(a.dateOfSighting + (a.timeOfSighting || ""))), [entries,id]);
  return <Modal title={id.startsWith("BG ·") ? id : "#" + id} eyebrow="Vehicle history"
    subtitle="All dates in this collection selection" onClose={close}>
    {history.slice(0, limit).map(e => <RideRow key={e.id} entry={e}
      detail={[e.dateOfSighting, e.timeOfSighting?.slice(0,5)].filter(Boolean).join(" · ")}
      journey={[e.boardingStation?.nameSnapshot,e.exitStation?.nameSnapshot].filter(Boolean).join(" → ")}
      trailing={e.isOpen ? "Open ride" : e.entryKind === "sighting" ? "Sighting" : e.entryKind !== "ride" ? "Unclassified" :
        durationLabel(e.timeOfSighting || "", e.exitTime || "", !!e.exitNextDay) || "Ride"} />)}
    {history.length > limit && <button className="text-button" onClick={() => setLimit(limit + 20)}>Show more entries</button>}
  </Modal>;
}

type Props = {
  entries: JournalEntry[];
  collection: JournalEntry[];
  travel: ReturnType<typeof buildJourneyStats>;
  today: string;
};

export default function RideTimeStats({ entries, collection, travel, today }: Props) {
  const { totals: p, monthly, weekdays: daily } = useMemo(() => ridePatterns(entries, today), [entries, today]);
  const [lines, setLines] = useState(true);
  const [time, setTime] = useState(false);
  const [limit, setLimit] = useState(5);
  const [history, setHistory] = useState("");
  const [pattern, setPattern] = useState("Weekday");
  const rows = lines ? (time ? p.byLineTime : p.lines) : (time ? p.byBusTime : p.buses);
  const hourly = travel.hours.map((value,h) => ({ value, label: String(h).padStart(2,"0") }));
  const points = pattern === "Weekday" ? daily : pattern === "Month" ?
    monthly.slice(-12).map(point => ({ ...point, label: shortMonth(point.label) })) : hourly;
  if (!p.rides) return <Panel>Mark trips as rides in Logbook to see ride patterns and time on board.</Panel>;
  return <>
    <Panel className="ride-measures">
      <div><strong>{p.rides}</strong>Rides</div>
      <div data-testid="time-total"><strong>{p.duration}</strong><span>Time on board</span><small>{p.coverage}</small></div>
      <div><strong>{p.activeDays}</strong>Active days</div>
      <div><strong>{p.average}</strong>Average ride</div>
    </Panel>
    <div className="ride-records">
      <Panel className="ride-facts">
        <h2>Most frequent</h2>
        <KeyValueRow label="Line" value={favorite(p.lines.map(row => ({ label: row.label, value: row.rides })))} />
        <KeyValueRow label="Month" value={favorite(monthly, longMonth)} />
        <KeyValueRow label="Day of the week" value={favorite(daily.map((point,i) => ({ ...point, label: weekdays[i] })))} />
        <KeyValueRow label="Boarding hour" value={favorite(hourly, h => h + ":00 – " + h + ":59")} />
      </Panel>
      <Panel className="ride-patterns">
        <h2>Ride patterns</h2>
        <PillRow>{["Weekday","Month","Hour"].map(label => <Pill key={label} label={label} selected={pattern === label} onClick={() => setPattern(label)} />)}</PillRow>
        <div className="pattern-scroll"><div className={pattern === "Hour" ? "hour-chart" : points.length > 8 ? "month-chart" : ""}>
          <ColumnChart points={points} height={106} />
        </div></div>
        <small className="muted">{pattern === "Hour" ? travel.knownTimes + " rides with boarding times" : pattern === "Month" ? "Up to 12 most recent active months" : "Rides by boarding day"}</small>
      </Panel>
    </div>
    <div className="ride-records">
      <Panel className="ride-facts">
        <h2>Rankings</h2>
        <div className="ride-rank-controls">
          <div role="group" aria-label="Rank by vehicle or line">
            <Pill label="Lines" selected={lines} onClick={() => { setLines(true); setLimit(5); }} />
            <Pill label="Vehicles" selected={!lines} onClick={() => { setLines(false); setLimit(5); }} />
          </div>
          <div role="group" aria-label="Sort rankings">
            <Pill label="Rides" selected={!time} onClick={() => { setTime(false); setLimit(5); }} />
            <Pill label="Time" selected={time} onClick={() => { setTime(true); setLimit(5); }} />
          </div>
        </div>
        {!rows.length && <p className="muted small">No {time ? "timed " : ""}rides with a recorded {lines ? "line" : "garage number"}.</p>}
        {rows.slice(0, limit).map(row => {
          const name = (row.label.startsWith("BG ·") ? "" : lines ? "Line " : "#") + row.label;
          return <div className="ride-rank" key={row.label}>
            {lines ? <strong>{name}</strong> : <button className="text-button" onClick={() => setHistory(row.label)} aria-label={"View history for " + name}>{name} ›</button>}
            <span>{row.rides} {row.rides === 1 ? "ride" : "rides"}</span><span>{row.duration}</span>
            <small className="muted">{row.timed} of {row.rides} timed</small>
            <progress aria-label={name + (time ? " time relative to leader" : " rides relative to leader")}
              max={time ? rows[0].seconds : rows[0].rides} value={time ? row.seconds : row.rides} />
          </div>;
        })}
        {rows.length > limit && <button className="text-button" onClick={() => setLimit(limit + 10)}>Show more</button>}
        {limit > 5 && <button className="text-button" onClick={() => setLimit(5)}>Show top five</button>}
      </Panel>
      <Panel className="ride-facts">
        <h2>Ride time</h2>
        <KeyValueRow label="Median ride" value={p.median} note={p.coverage} />
        <KeyValueRow label="Longest ride" value={p.longest} note={p.longestDetail} />
        <KeyValueRow label="Most ridden vehicle" value={p.mostRidden} />
        <KeyValueRow label="Most time on one vehicle" value={p.mostTime} />
        <p className="muted small">Only confirmed positive durations count. Overnight rides count on their boarding date.</p>
        {!!p.unconfirmed && <p className="small">{p.unconfirmed} {p.unconfirmed === 1 ? "ride has" : "rides have"} an earlier exit time. Confirm overnight trips in the entry editor.</p>}
      </Panel>
    </div>
    {history && <VehicleHistory entries={collection} id={history} close={() => setHistory("")} />}
  </>;
}
