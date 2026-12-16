"use client";

import { useMemo, useState } from "react";
import { buildInsightsSummary, buildJourneyStats, inDateRange, type LogbookRange, RANGES, WEEKDAYS, InsightsSummary, longMonth, percent, shortMonth } from "../lib/analytics";
import { modes } from "../lib/networks";
import { buildRidePeriods } from "../lib/analytics";
import RideTimeStats from "./RideTimeStats";
import type { BusLogger } from "../lib/useBusLogger";
import { ColumnChart, EmptyState, Eyebrow, KeyValueRow, MetricTile, Panel, Pill, PillRow, RankedRows, ScreenHeader, SectionLabel, SegmentedBar, Tag } from "./ui";

/** StatisticsScreen.kt: the same breakdown of your rides, scoped to all or one collection. */
export default function Stats({ logger, scope, setScope, onReview }: {
  logger: BusLogger;
  scope: string | null;
  setScope: (id: string | null) => void;
  onReview: () => void;
}) {
  const journals = logger.journals;
  const [range, setRange] = useState<LogbookRange>("ALL");
  const selected = journals.find((j) => j.id === scope);
  const collection = selected?.entries ?? logger.allEntries;
  const entries = useMemo(() => collection.filter((entry) => inDateRange(entry, range)), [collection, range]);
  const travel = useMemo(() => buildJourneyStats(entries), [entries]);
  const summary = useMemo(() => buildInsightsSummary(entries), [entries]);

  const breakdown = useMemo(() => modes.flatMap(([id,label]) => {
    const logs = collection.filter(e => (e.mode || "bus") === id);
    if (!logs.length) return [];
    const totals = buildRidePeriods(logs).periods[3];
    return [{id,label,totals,logs:logs.length}];
  }),[collection]);
  return <>
    <ScreenHeader title="Stats" />
    {journals.length > 1 && <PillRow>
      <Pill label="All" selected={!selected} onClick={() => setScope(null)} count={logger.allEntries.length} />
      {journals.map((j) => <Pill key={j.id} label={j.name} selected={scope === j.id} onClick={() => setScope(j.id)} count={j.entries.length} />)}
    </PillRow>}
    {!!journals.length && <>
      {collection.some(e => e.networkId === "belgrade") && <>
        <SectionLabel title="Transport modes · All time" />
        <Panel>{breakdown.map(({id,label,totals,logs}) => <KeyValueRow key={id} label={label}
          value={totals.rides + (totals.rides === 1 ? " ride" : " rides") + " · " + totals.duration}
          note={logs + (logs === 1 ? " log · " : " logs · ") + totals.lines.length + (id === "bg_voz" ? " rail corridor" : " line") + (totals.lines.length === 1 ? "" : "s")}/>)}</Panel>
      </>}
      <RideTimeStats entries={collection} />
      <div className="section-label-row">
        <SectionLabel title="Logbook breakdown" />
      <label className="option-chip"><Eyebrow tone="muted">Range</Eyebrow>
        <select value={range} onChange={(e) => setRange(e.target.value as LogbookRange)}>
          {(Object.keys(RANGES) as LogbookRange[]).map((key) => <option key={key} value={key}>{RANGES[key].label}</option>)}
        </select>
      </label>
      </div>
    </>}
    {!journals.length ? <EmptyState icon="stats" title="No data yet" subtitle="Log a few rides and this page turns them into stats about the vehicles and lines you pick." />
      : !entries.length ? <EmptyState icon="stats" title="No entries for this selection" subtitle="Try another collection or date range." />
      : <><TravelStats travel={travel} onReview={onReview} /><SectionLabel title="All logbook entries" /><StatsContent summary={summary} /></>}
  </>;
}

export function StatsContent({ summary }: { summary: InsightsSummary }) {
  const unknown = Math.max(0, summary.totalLogs - summary.singleBuses - summary.doubleBuses);
  const months = summary.monthlyActivity.slice(-12).map((p) => ({ label: shortMonth(p.label), value: p.value }));
  return <div className="stats-layout">
    <div className="tile-row four">
      <MetricTile label="Entries" value={summary.totalLogs} caption="logged" />
      <MetricTile label="Vehicles" value={summary.uniqueBuses} caption="distinct garage no." />
      <MetricTile label="Repeat rate" value={`${summary.repeatRatePercent}%`} progress={summary.repeatRatePercent / 100} />
      <MetricTile label="Latest streak" value={`${summary.currentStreak}d`} caption="consecutive days" accent={summary.currentStreak > 1} />
    </div>
    <div className="stats-columns">
      <div className="stack">
        {summary.topLines.length > 0 && <section><SectionLabel title="Line choices" />
          <Panel>
            <div className="panel-title-row"><div><Eyebrow tone="muted">Most logged</Eyebrow><strong className="mono big">Line {summary.topLineLabel}</strong></div><Tag>{percent(summary.topLineCount, summary.totalLogs)}% of entries</Tag></div>
            <RankedRows points={summary.topLines} total={summary.totalLogs} labelPrefix="Line " />
          </Panel></section>}
        {summary.topModels.length > 0 && <section><SectionLabel title="Model choices" /><Panel><RankedRows points={summary.topModels} total={summary.totalLogs} color="var(--accent)" /></Panel></section>}
        {summary.garageRanges.length > 0 && <section><SectionLabel title="Fleet ranges" /><Panel><RankedRows points={summary.garageRanges} total={summary.totalLogs} color="var(--primary-light)" /></Panel></section>}
      </div>
      <div className="stack">
        {summary.singleBuses + summary.doubleBuses > 0 && <section><SectionLabel title="Bus size" /><Panel>
          <SegmentedBar segments={[{ label: "Single", value: summary.singleBuses, color: "var(--primary)" }, { label: "Double", value: summary.doubleBuses, color: "var(--accent)" }, { label: "Unknown", value: unknown, color: "var(--border)" }]} />
        </Panel></section>}
        {summary.weekdayActivity.some((p) => p.value > 0) && <section><SectionLabel title="Weekly rhythm" /><Panel><ColumnChart points={summary.weekdayActivity} height={110} /></Panel></section>}
        {months.length > 0 && <section><SectionLabel title="Monthly volume" /><Panel><ColumnChart points={months} height={110} /><p className="muted small chart-note">Dashed line = average · {months.length} most recent active months</p></Panel></section>}
        <section><SectionLabel title="Records" /><Panel flush className="kv-panel">
          <KeyValueRow label="Busiest month" value={longMonth(summary.busiestMonthLabel)} note={`${summary.busiestMonthCount} entries`} />
          <KeyValueRow label="Top model" value={summary.topModelLabel} note={`${summary.topModelCount} entries`} />
          <KeyValueRow label="Longest break" value={`${summary.longestGapDays} days`} note="between two logged dates" />
        </Panel></section>
      </div>
    </div>
  </div>;
}

const hourText = (hour: number) => String(hour).padStart(2, "0");

function TravelStats({ travel, onReview }: { travel: ReturnType<typeof buildJourneyStats>; onReview: () => void }) {
  const { rides, sightings, unknown, peakHours, knownTimes, knownDays, weekdays, hours, stations } = travel;
  const maxCell = Math.max(1, ...weekdays.flat());
  const [stationView, setStationView] = useState<"rides" | "boarding" | "exit">("rides");
  const ranked = [...stations].filter((s) => s[stationView] > 0).sort((a, b) => b[stationView] - a[stationView]);
  const stationNames = new Set(stations.map((s) => s.name));
  const top = ranked.filter((s, i) => i < 5 || s[stationView] === ranked[4]?.[stationView]);
  const rankRows = (rows: typeof ranked) => rows.map((station) => <div className="station-stat" key={station.id}>
    <div><strong>{station.name}</strong>
      {stationNames.size !== stations.length && <small className="mono muted">{station.id}</small>}
      <small className="muted">{station.boarding} boarding · {station.exit} exit</small>
    </div>
    <strong className="mono">{station[stationView]}×</strong>
  </div>);

  return <>
    <SectionLabel title="Private travel stats" />
    <Panel highlighted className="travel-summary">
      <strong className="mono">{rides} {rides === 1 ? "ride" : "rides"}</strong>
      <span>{sightings} {sightings === 1 ? "sighting" : "sightings"} · {unknown} unclassified</span>
      {unknown > 0 && <button type="button" onClick={onReview} className="text-button">Review in Logbook</button>}
      <p className="muted small">Only entries marked as rides count toward boarding times and station visits.</p>
    </Panel>
    {rides > 0 && <>
      <SectionLabel title="Boarding times" />
      <Panel>
        <div className="panel-title-row"><strong>{peakHours.length ? "Peak " + peakHours.map((h) => hourText(h) + ":00").join(", ") : "No recorded times"}</strong>
          <Tag>{knownTimes} of {rides} timed</Tag></div>
        <p className="muted small">{rides - knownTimes} missing boarding times · {knownTimes - knownDays} timed entries without a valid date</p>
        {/* The horizontal scroll region must be reachable to pan both tables with arrow keys. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        {!!knownTimes && <div className="hour-grid" role="region" aria-label="Boardings by hour and weekday" tabIndex={0}>
          {[0, 12].map((start) => <table key={start} className="time-heatmap mono">
            <caption className="sr-only">Local boarding counts for hours {start} through {start + 11}</caption>
            <thead><tr><th scope="col">Hour</th>{hours.slice(start, start + 12).map((_, i) => <th key={i} scope="col">{hourText(i + start)}</th>)}</tr></thead>
            <tbody>
              {weekdays.map((row, d) => <tr key={d}><th scope="row">{WEEKDAYS[d]}</th>
                {row.slice(start, start + 12).map((count, i) => <td key={i} title={WEEKDAYS[d] + " " + hourText(i + start) + ":00 · " + count + " rides"}
                  style={count ? { backgroundColor: "rgba(65,105,225," + (0.34 + 0.55 * count / maxCell) + ")" } : undefined}>
                  {count || <span className="sr-only">0</span>}</td>)}
              </tr>)}
              <tr><th scope="row">All</th>{hours.slice(start, start + 12).map((count, i) => <td key={i}>{count}</td>)}</tr>
            </tbody>
          </table>)}
        </div>}
        <p className="muted small">Each column covers one local hour. Brighter cells show more rides.</p>
      </Panel>
      <SectionLabel title="Most visited stations" />
      <Panel>
        <p className="small">{travel.boardings} of {rides} boarding stops · {travel.exits} of {rides} exit stops · {travel.both} complete pairs</p>
        <p className="muted small">{stations.length} distinct stops. A ride counts once per stop, even when both ends match.</p>
        {stations.length > 0 && <>
          <PillRow>
            <Pill label="Rides" selected={stationView === "rides"} onClick={() => setStationView("rides")} />
            <Pill label="Boarding" selected={stationView === "boarding"} onClick={() => setStationView("boarding")} />
            <Pill label="Exit" selected={stationView === "exit"} onClick={() => setStationView("exit")} />
          </PillRow>
          {!ranked.length && <p className="small muted">No stations recorded for this endpoint.</p>}
          {rankRows(top)}
          {ranked.length > top.length && <details><summary>Show {ranked.length - top.length} more stations</summary>{rankRows(ranked.slice(top.length))}</details>}
        </>}
      </Panel>
    </>}
  </>;
}
