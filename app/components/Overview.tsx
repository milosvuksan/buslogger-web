"use client";

import { groupKey,vehicleKey,lineKey } from "../lib/identity";
import { useMemo } from "react";
import { buildDailyActivity, buildHomeStats, countNewBuses, modelOf, percent } from "../lib/analytics";
import { kindLabels, sightingSortKey } from "../lib/store";
import { stationSummary } from "../lib/transit";
import type { BusLogger } from "../lib/useBusLogger";
import type { JournalEntry } from "../lib/types";
import { ActivityStrip, EmptyState, Eyebrow, Icon, MetricTile, Panel, RideRow, ScreenHeader, SectionLabel, Tag } from "./ui";

const ACTIVITY_DAYS = 30;

type Props = {
  logger: BusLogger;
  onLog: () => void;
  onCreateJournal: () => void;
  onOpenRides: (journalId?: string, garage?: string) => void;
  onOpenStats: () => void;
  onOpenCommunity: () => void;
};

function topPicks(entries: JournalEntry[]) {
  const top = (select: (e: JournalEntry) => string) => {
    const counts = new Map<string, number>();
    for (const e of entries) { const v = select(e); if (v.trim()) counts.set(v, (counts.get(v) ?? 0) + 1); }
    let best: [string, number] | null = null;
    for (const item of counts) if (!best || item[1] > best[1]) best = item;
    return best;
  };
  const line = top(lineKey);
  const model = top((e) => e.busModel.trim() || modelOf(e));
  const bus = top(vehicleKey);
  return [
    line && { label: "Favourite line", value: line[0], count: line[1] },
    model && { label: "Favourite model", value: model[0], count: model[1] },
    bus && bus[1] > 1 && { label: "Most logged vehicle", value: `#${bus[0]}`, count: bus[1] },
  ].filter((p): p is { label: string; value: string; count: number } => !!p);
}

/** HomeScreen.kt: total rides, 30-day activity, picks, recent rides and collections. */
export default function Overview({ logger, onLog, onCreateJournal, onOpenRides, onOpenStats, onOpenCommunity }: Props) {
  const entries = logger.allEntries;
  const stats = useMemo(() => buildHomeStats(entries), [entries]);
  const newBuses = useMemo(() => countNewBuses(entries, ACTIVITY_DAYS), [entries]);
  const activity = useMemo(() => buildDailyActivity(entries, ACTIVITY_DAYS), [entries]);
  const lastWeek = activity.slice(-7).reduce((s, p) => s + p.value, 0);
  const recent = useMemo(() => [...entries].sort((a, b) => sightingSortKey(b).localeCompare(sightingSortKey(a))).slice(0, 6), [entries]);
  const picks = useMemo(() => topPicks(entries), [entries]);
  const logAction = logger.journals.length ? onLog : onCreateJournal;

  if (!entries.length) {
    return <>
      <ScreenHeader title="Overview" />
      <EmptyState icon="bus" title={logger.journals.length ? "No rides yet" : "Start logging"}
        subtitle="Start with a line or vehicle number. You can add more details later."
        action={logger.journals.length ? "Log first ride" : "Create collection"} onAction={logAction} />
      {!logger.session && <Panel className="welcome-panel">
        <Eyebrow>Works like the app</Eyebrow>
        <h2>Your logbook lives in this browser until you sign in</h2>
        <p className="muted">Sign in with your BusLogger account in Settings to sync entries with your phone. Local entries are merged into your account.</p>
        <div className="button-row"><button type="button" className="button button-ghost" onClick={onOpenCommunity}><Icon name="community" size={16} /> See what others log</button></div>
      </Panel>}
    </>;
  }

  return <>
    <ScreenHeader title="Overview" />
    <div className="overview-grid">
      <div className="stack">
        <Panel highlighted>
          <div className="hero-row">
            <div><Eyebrow>Total entries</Eyebrow><strong className="mono hero-number">{stats.totalLogs}</strong></div>
            <div className="hero-side"><Tag tone={lastWeek > 0 ? "accent" : "muted"}>+{lastWeek} / 7d</Tag><span className="mono muted">Latest streak · {stats.currentStreak}d</span></div>
          </div>
          <ActivityStrip points={activity} />
        </Panel>
        <div className="tile-row three">
          <MetricTile label="Vehicles" value={stats.uniqueBuses} />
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
        <SectionLabel title="Recent entries" action="Logbook" onAction={() => onOpenRides()} />
        <Panel flush>{recent.map((e) => <RideRow key={e.id} entry={e} detail={e.busModel || (e.garageNumber ? modelOf(e) : e.lineTitle)} journey={stationSummary(e)} trailing={<>{e.dateOfSighting}<small className="ride-clock">{kindLabels[e.entryKind ?? "unknown"]}</small>{e.timeOfSighting && <small className="ride-clock">{e.entryKind === "ride" ? "Boarded " : ""}{e.timeOfSighting}</small>}{e.exitTime && <small className="ride-clock">Exited {e.exitTime}{e.exitNextDay && " (+1 day)"}</small>}</>} onClick={() => onOpenRides(logger.journals.find((j) => j.entries.includes(e))?.id, groupKey(e))} />)}</Panel>
        {logger.journals.length > 1 && <>
          <SectionLabel title="Collections" />
          <Panel flush>{[...logger.journals].sort((a, b) => b.entries.length - a.entries.length).map((j) => <button type="button" className="collection-row" key={j.id} onClick={() => onOpenRides(j.id)}>
            <i className={j.id === logger.defaultJournalId ? "default" : ""} /><span title={j.name}>{j.id === logger.defaultJournalId && <span className="sr-only">Default collection · </span>}{j.name}</span><b className="mono">{j.entries.length}</b><small className="mono muted">{percent(j.entries.length, entries.length)}%</small>
          </button>)}</Panel>
        </>}
      </div>
    </div>
  </>;
}
