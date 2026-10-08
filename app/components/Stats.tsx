"use client";

import { useMemo, useState } from "react";
import { buildInsightsSummary, InsightsSummary, longMonth, percent, shortMonth } from "../lib/analytics";
import type { BusLogger } from "../lib/useBusLogger";
import { ColumnChart, EmptyState, Eyebrow, KeyValueRow, MetricTile, Panel, Pill, PillRow, RankedRows, ScreenHeader, SectionLabel, SegmentedBar, Tag } from "./ui";

/** StatisticsScreen.kt: the same breakdown of your rides, scoped to all or one collection. */
export default function Stats({ logger }: { logger: BusLogger }) {
  const [scope, setScope] = useState<string | null>(null);
  const journals = logger.journals;
  const entries = useMemo(() => (scope ? journals.find((j) => j.id === scope)?.entries ?? [] : logger.allEntries), [scope, journals, logger.allEntries]);
  const summary = useMemo(() => buildInsightsSummary(entries), [entries]);

  return <>
    <ScreenHeader title="Stats" />
    {journals.length > 1 && <PillRow>
      <Pill label="All" selected={scope === null} onClick={() => setScope(null)} count={logger.allEntries.length} />
      {journals.map((j) => <Pill key={j.id} label={j.name} selected={scope === j.id} onClick={() => setScope(j.id)} count={j.entries.length} />)}
    </PillRow>}
    {!journals.length ? <EmptyState icon="stats" title="No data yet" subtitle="Log a few rides and this page turns them into stats about the buses and lines you pick." />
      : !entries.length ? <EmptyState icon="stats" title="No rides in this collection" subtitle="Pick another collection or log a ride to see its breakdown." />
      : <StatsContent summary={summary} />}
  </>;
}

export function StatsContent({ summary }: { summary: InsightsSummary }) {
  const unknown = Math.max(0, summary.totalLogs - summary.singleBuses - summary.doubleBuses);
  const months = summary.monthlyActivity.slice(-12).map((p) => ({ label: shortMonth(p.label), value: p.value }));
  return <div className="stats-layout">
    <div className="tile-row four">
      <MetricTile label="Rides" value={summary.totalLogs} caption="logged" />
      <MetricTile label="Buses" value={summary.uniqueBuses} caption="distinct garage no." />
      <MetricTile label="Repeat rate" value={`${summary.repeatRatePercent}%`} progress={summary.repeatRatePercent / 100} />
      <MetricTile label="Streak" value={`${summary.currentStreak}d`} caption="consecutive days" accent={summary.currentStreak > 1} />
    </div>
    <div className="stats-columns">
      <div className="stack">
        {summary.topLines.length > 0 && <section><SectionLabel title="Line choices" />
          <Panel>
            <div className="panel-title-row"><div><Eyebrow tone="muted">Most ridden</Eyebrow><strong className="mono big">Line {summary.topLineLabel}</strong></div><Tag>{percent(summary.topLineCount, summary.totalLogs)}% of rides</Tag></div>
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
          <KeyValueRow label="Busiest month" value={longMonth(summary.busiestMonthLabel)} note={`${summary.busiestMonthCount} rides`} />
          <KeyValueRow label="Top model" value={summary.topModelLabel} note={`${summary.topModelCount} rides`} />
          <KeyValueRow label="Longest break" value={`${summary.longestGapDays} days`} note="between two ride dates" />
        </Panel></section>
      </div>
    </div>
  </div>;
}
