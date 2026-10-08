"use client";

import { useMemo } from "react";
import { buildDailyActivity, buildHomeStats, countNewBuses, getBusModelFromGarage, percent } from "../lib/analytics";
import type { BusLogger } from "../lib/useBusLogger";
import type { JournalEntry } from "../lib/types";
import { ActivityStrip, EmptyState, Eyebrow, Icon, MetricTile, Panel, RideRow, ScreenHeader, SectionLabel, Tag } from "./ui";

const ACTIVITY_DAYS = 30;

type Props = {
  logger: BusLogger;
  onLog: () => void;
  onCreateJournal: () => void;
  onOpenRides: () => void;
  onOpenStats: () => void;
  onOpenCommunity: () => void;
  onOpenBus: (garage: string) => void;
};

function topPicks(entries: JournalEntry[]) {
  const top = (select: (e: JournalEntry) => string) => {
    const counts = new Map<string, number>();
    for (const e of entries) { const v = select(e); if (v.trim()) counts.set(v, (counts.get(v) ?? 0) + 1); }
    let best: [string, number] | null = null;
    for (const item of counts) if (!best || item[1] > best[1]) best = item;
    return best;
  };
  const line = top((e) => e.lineNumber);
  const model = top((e) => e.busModel.trim() || getBusModelFromGarage(e.garageNumber));
  const bus = top((e) => e.garageNumber);
  return [
    line && { label: "Favourite line", value: line[0], count: line[1] },
    model && { label: "Favourite model", value: model[0], count: model[1] },
    bus && bus[1] > 1 && { label: "Most ridden bus", value: `#${bus[0]}`, count: bus[1] },
  ].filter((p): p is { label: string; value: string; count: number } => !!p);
}

/** HomeScreen.kt: total rides, 30-day activity, picks, recent rides and collections. */
export default function Overview({ logger, onLog, onCreateJournal, onOpenRides, onOpenStats, onOpenCommunity, onOpenBus }: Props) {
  const entries = logger.allEntries;
  const stats = useMemo(() => buildHomeStats(entries), [entries]);
  const newBuses = useMemo(() => countNewBuses(entries, ACTIVITY_DAYS), [entries]);
  const activity = useMemo(() => buildDailyActivity(entries, ACTIVITY_DAYS), [entries]);
  const lastWeek = activity.slice(-7).reduce((s, p) => s + p.value, 0);
  const recent = useMemo(() => [...entries].sort((a, b) => b.dateOfSighting.localeCompare(a.dateOfSighting)).slice(0, 6), [entries]);
  const picks = useMemo(() => topPicks(entries), [entries]);
  const logAction = logger.journals.length ? onLog : onCreateJournal;

  if (!entries.length) {
    return <>
      <ScreenHeader title="Overview" />
      <EmptyState icon="bus" title={logger.journals.length ? "No rides yet" : "Start tracking"}
        subtitle="Log every bus you ride — garage number, line and date. Stats about your choices build up automatically."
        action={logger.journals.length ? "Log first ride" : "Create collection"} onAction={logAction} />
      {!logger.session && <Panel className="welcome-panel">
        <Eyebrow>Works like the app</Eyebrow>
        <h2>Your logbook lives in this browser until you sign in</h2>
        <p className="muted">Sign in with your BusLogger account in Settings to sync the same rides as your phone. Rides you log first are merged into your account.</p>
        <div className="button-row"><button type="button" className="button button-ghost" onClick={onOpenCommunity}><Icon name="community" size={16} /> See what others ride</button></div>
      </Panel>}
    </>;
  }

  return <>
    <ScreenHeader title="Overview" />
    <div className="overview-grid">
      <div className="stack">
        <Panel highlighted>
          <div className="hero-row">
            <div><Eyebrow>Total rides</Eyebrow><strong className="mono hero-number">{stats.totalLogs}</strong></div>
            <div className="hero-side"><Tag tone={lastWeek > 0 ? "accent" : "muted"}>+{lastWeek} / 7d</Tag><span className="mono muted">{stats.currentStreak}d streak</span></div>
          </div>
          <ActivityStrip points={activity} />
          <div className="strip-labels mono"><span>{ACTIVITY_DAYS}D AGO</span><span>TODAY</span></div>
        </Panel>
        <div className="tile-row three">
          <MetricTile label="Buses" value={stats.uniqueBuses} />
          <MetricTile label="Lines" value={stats.uniqueLines} />
          <MetricTile label={`New · ${ACTIVITY_DAYS}d`} value={newBuses} accent={newBuses > 0} />
        </div>
        <button type="button" className="button button-primary button-block" onClick={logAction}><Icon name="plus" /> Log a ride</button>
        {picks.length > 0 && <>
          <SectionLabel title="Your picks" action="Stats" onAction={onOpenStats} />
          <Panel flush>{picks.map((pick) => <div className="pick-row" key={pick.label}>
            <div><small className="muted">{pick.label}</small><strong className="mono">{pick.value}</strong></div>
            <div className="pick-count"><span className="mono">{pick.count}×</span><small className="mono muted">{percent(pick.count, entries.length)}%</small></div>
          </div>)}</Panel>
        </>}
      </div>
      <div className="stack">
        <SectionLabel title="Recent rides" action="All" onAction={onOpenRides} />
        <Panel flush>{recent.map((e) => <RideRow key={e.id} garage={e.garageNumber} line={e.lineNumber} detail={e.busModel || getBusModelFromGarage(e.garageNumber) || e.lineTitle} trailing={e.dateOfSighting} onClick={() => onOpenBus(e.garageNumber)} />)}</Panel>
        {logger.journals.length > 1 && <>
          <SectionLabel title="Collections" />
          <Panel flush onClick={onOpenRides}>{[...logger.journals].sort((a, b) => b.entries.length - a.entries.length).map((j) => <div className="collection-row" key={j.id}>
            <i className={j.id === logger.defaultJournalId ? "default" : ""} /><span>{j.name}</span><b className="mono">{j.entries.length}</b><small className="mono muted">{percent(j.entries.length, entries.length)}%</small>
          </div>)}</Panel>
        </>}
      </div>
    </div>
  </>;
}
