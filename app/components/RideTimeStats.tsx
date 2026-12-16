"use client";

import { useMemo, useState } from "react";
import { buildRidePeriods, todayIso } from "../lib/analytics";
import type { JournalEntry } from "../lib/types";
import { Eyebrow, KeyValueRow, Panel, Pill, SectionLabel } from "./ui";
import "./ride-stats.css";

export default function RideTimeStats({ entries }: { entries: JournalEntry[] }) {
  const today = todayIso();
  const { periods, excludedDates } = useMemo(() => buildRidePeriods(entries, today), [entries, today]);
  const [index, select] = useState(3);
  const [lines, setLines] = useState(false);
  const [time, setTime] = useState(false);
  const [limit, setLimit] = useState(5);
  const p = periods[index];
  const rows = lines ? (time ? p.byLineTime : p.lines) : (time ? p.byBusTime : p.buses);
  const group = lines ? "Line " : "#";
  if (!entries.length) return null;
  if (!periods[3].rides && !excludedDates) return <>
    <SectionLabel title="Time on board" />
    <Panel><p className="muted small">Mark trips as rides in Logbook. Add boarding and exit times to see weekly, monthly and yearly totals.</p></Panel>
  </>;
  return <section className="ride-times" aria-label="Private ride statistics">
    <SectionLabel title="Time on board" />
    <div className="tile-row four" role="group" aria-label="Choose a period for ride records">
      {periods.map((period,i) => <button type="button" key={period.label}
        className="panel ride-period" aria-pressed={i === index} onClick={() => { select(i); setLimit(5); }}>
        <Eyebrow tone="muted">{period.label}</Eyebrow>
        <strong className="mono">{period.duration}</strong>
        <small>{period.rides ? period.coverage : "No rides"}</small>
      </button>)}
    </div>
    <p className="muted small">Rides only · Weeks start Monday. Overnight rides count on their boarding date.</p>
    {excludedDates > 0 && <p className="muted small">Excluded {excludedDates} with future or invalid dates.</p>}
    <div className="ride-records">
      <div>
        <SectionLabel title={"Ride records · " + p.label} />
        <Panel className="ride-facts">
          <div className="panel-title-row">
            <strong>{p.rides} {p.rides === 1 ? "ride" : "rides"} · {p.activeDays} active {p.activeDays === 1 ? "day" : "days"}</strong>
            <small className="muted">{p.start} – {p.end}</small>
          </div>
          {p.rides ? <>
            <KeyValueRow label="Most ridden vehicle" value={p.mostRidden} />
            <KeyValueRow label="Most time on one vehicle" value={p.mostTime} />
            <KeyValueRow label="Average ride" value={p.average} note={p.coverage} />
            <KeyValueRow label="Longest ride" value={p.longest} note={p.longestDetail} />
            {p.timed < p.rides && <p className="small muted">Only rides with both times and a positive duration contribute to time totals.</p>}
            {!!p.unconfirmed && <p className="small">{p.unconfirmed} {p.unconfirmed === 1 ? "ride has" : "rides have"} an earlier exit time. Confirm overnight trips in the entry editor.</p>}
          </> : <p className="muted small">Choose a different period to see your ride records.</p>}
        </Panel>
      </div>
      {p.rides > 0 && <div>
        <SectionLabel title={"Rankings · " + p.label} />
        <Panel>
          <div className="ride-rank-controls">
            <div role="group" aria-label="Rank by vehicle or line">
              <Pill label="Vehicles" selected={!lines} onClick={() => { setLines(false); setLimit(5); }} />
              <Pill label="Lines" selected={lines} onClick={() => { setLines(true); setLimit(5); }} />
            </div>
            <div role="group" aria-label="Sort rankings">
              <Pill label="Rides" selected={!time} onClick={() => { setTime(false); setLimit(5); }} />
              <Pill label="Time" selected={time} onClick={() => { setTime(true); setLimit(5); }} />
            </div>
          </div>
          {!rows.length && <p className="muted small">No {time ? "timed " : ""}rides with a recorded {lines ? "line" : "garage number"}.</p>}
          {rows.slice(0,limit).map(row => <div key={row.label} className="ride-rank">
            <strong>{!row.label.startsWith("BG ·") && group}{row.label}</strong>
            <span className="mono">{row.rides} {row.rides === 1 ? "ride" : "rides"}</span>
            <span className="mono">{row.duration}</span>
            <small className="muted">{row.timed} of {row.rides} timed</small>
            <progress aria-label={group + row.label + (time ? " time relative to leader" : " rides relative to leader")}
              max={time ? rows[0].seconds : rows[0].rides} value={time ? row.seconds : row.rides} />
          </div>)}
          {rows.length > limit && <button type="button" className="text-button" onClick={() => setLimit(limit + 10)}>Show more</button>}
          {limit > 5 && <button type="button" className="text-button" onClick={() => setLimit(5)}>Show top five</button>}
        </Panel>
      </div>}
    </div>
  </section>;
}
