"use client";

import { useEffect, useMemo, useState } from "react";
import { community as loadCommunity, publicProfile } from "../lib/api";
import { modelOf, longMonth } from "../lib/analytics";
import type { Community as CommunityData, PeriodKey, PublicProfile } from "../lib/types";
import { useShowMore, ActivityStrip, ColumnChart, EmptyState, Eyebrow, Icon, IconButton, KeyValueRow, MetricTile, Panel, RankedRows, RideRow, ScreenHeader, SectionLabel, SegmentedBar, Tag, toast } from "./ui";

const PERIOD_LABELS: Record<PeriodKey, string> = { today: "Today", week: "7 days", month: "30 days", all: "All time" };
const PERIOD_DAYS: Record<PeriodKey, number> = { today: 1, week: 7, month: 30, all: 0 };

function inPeriod(date: string, period: PeriodKey, generatedAt: string): boolean {
  const days = PERIOD_DAYS[period];
  if (!days) return true;
  const end = Date.parse(generatedAt.slice(0, 10));
  const day = Date.parse(date.slice(0, 10));
  return day >= end - (days - 1) * 86_400_000 && day <= end;
}

type Props = { networkId:string; signedIn: boolean; isPublic: boolean; onOpenProfile: (username: string) => void; onOpenSettings: () => void };

/** Public dashboard: community totals, leaderboards, the latest public logs and spotter profiles. */
export default function Community({ networkId, signedIn, isPublic, onOpenProfile, onOpenSettings }: Props) {
  const [data, setData] = useState<CommunityData | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [period, setPeriod] = useState<PeriodKey>("week");
  const [board, setBoard] = useState<"logs" | "uniqueBuses" | "uniqueLines">("logs");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const more = useShowMore(limit, ".spotter-card", () => setLimit(limit + 30));

  useEffect(() => { loadCommunity(networkId).then((value) => { setData(value); setStatus("ready"); }).catch(() => setStatus("error")); }, [networkId]);

  const feed = useMemo(() => data?.feed?.filter((log) => inPeriod(log.dateOfSighting, period, data.generatedAt)) ?? [], [data, period]);
  const leaderboard = useMemo(() => [...(data?.leaderboards?.[period] ?? [])].sort((a, b) => b[board] - a[board] || b.logs - a.logs), [data, period, board]);
  const spotters = useMemo(() => (data?.items ?? []).filter((p) => `${p.displayName} ${p.username} ${p.bio}`.toLowerCase().includes(query.trim().toLowerCase())), [data, query]);
  const summary = data?.periods?.[period];
  const breakdown = data?.breakdowns?.[period];

  return <>
    <ScreenHeader title="Community" subtitle="Logs and leaderboards from spotters who share their stats">
      <div className="segmented-tabs" role="group" aria-label="Period">{(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((key) => <button type="button" aria-pressed={period === key} key={key} className={period === key ? "active" : ""} onClick={() => setPeriod(key)}>{PERIOD_LABELS[key]}</button>)}</div>
    </ScreenHeader>
    <nav aria-label="City guides" className="hub-links">
      <a href="#/cities/novi_sad">Novi Sad guide</a><a href="#/cities/belgrade">Belgrade guide</a>
    </nav>

    {status === "loading" && <Panel><div className="progress-indeterminate" /><p role="status" className="muted small">Loading community statistics…</p></Panel>}
    {status === "error" && <EmptyState icon="community" title="Community statistics are unavailable" subtitle="The BusLogger server could not be reached. Your own logbook still works — try again in a moment." action="Retry" onAction={() => { setStatus("loading"); loadCommunity(networkId).then((v) => { setData(v); setStatus("ready"); }).catch(() => setStatus("error")); }} />}

    {status === "ready" && data && summary && <>
      <div className="tile-row four">
        <MetricTile label="Logs" value={summary.logs.toLocaleString()} caption="in this period" />
        <MetricTile label="Vehicles" value={summary.uniqueBuses} caption="distinct garage no." />
        <MetricTile label="Lines" value={summary.uniqueLines} caption="distinct lines" />
        <MetricTile label="Spotters" value={summary.activeSpotters} caption="public accounts" accent={summary.activeSpotters > 0} />
      </div>

      {signedIn && !isPublic && <Panel className="cta-panel"><div><Eyebrow>Join the leaderboard</Eyebrow><p>Your stats are private. Pick a username and turn on public statistics to appear here.</p></div><button type="button" className="button button-primary" onClick={onOpenSettings}>Share my stats</button></Panel>}

      <div className="community-grid">
        <section>
          <SectionLabel title={`Leaderboard · ${PERIOD_LABELS[period]}`} />
          <Panel flush>
            <div className="board-tabs">{([["logs", "Logs"], ["uniqueBuses", "Vehicles"], ["uniqueLines", "Lines"]] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={board === key} className={board === key ? "active" : ""} onClick={() => setBoard(key)}>{label}</button>)}</div>
            {leaderboard.length ? leaderboard.slice(0, 10).map((row, i) => <button type="button" className="board-row" key={row.username} onClick={() => onOpenProfile(row.username)}>
              <span className={`mono rank rank-${i + 1}`}>{i < 3 ? <Icon name="trophy" size={15} /> : String(i + 1).padStart(2, "0")}</span>
              <span className="board-name"><b>{row.displayName}</b><small className="muted">@{row.username}</small></span>
              <span className="mono board-value">{row[board]}</span>
            </button>) : <p className="empty-row">No public logs in this period yet.</p>}
          </Panel>
        </section>
        <section>
          <SectionLabel title="Community activity · 30 days" />
          <Panel>
            <ActivityStrip points={data.daily} height={56} />
          </Panel>
          {breakdown && breakdown.topLines.length > 0 && <><SectionLabel title="Most logged lines" /><Panel><RankedRows points={breakdown.topLines.slice(0, 5)} total={summary.logs} labelPrefix="Line " /></Panel></>}
          {breakdown && breakdown.topModels.length > 0 && <><SectionLabel title="Most logged models" /><Panel><RankedRows points={breakdown.topModels.slice(0, 5)} total={summary.logs} color="var(--accent)" /></Panel></>}
        </section>
      </div>

      <SectionLabel title={`Latest public logs · ${feed.length}`} />
      <Panel flush>{feed.length ? feed.slice(0, 15).map((log) => <RideRow key={`${log.username}-${log.id}`} entry={log}
        detail={[log.garageNumber ? modelOf(log) : log.busModel,log.displayName].filter(Boolean).join(" · ")} trailing={log.dateOfSighting} onClick={() => log.username && onOpenProfile(log.username)} />)
        : <p className="empty-row">No public logs in this period. Try a wider range.</p>}</Panel>

      <div className="section-label-row"><SectionLabel title="Spotters" /><label className="search-field compact"><Icon name="search" size={16} /><span className="sr-only">Search spotters</span><input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(30); }} placeholder="Search spotters" /></label></div>
      <span className="sr-only" role="status">{Math.min(limit,spotters.length)} of {spotters.length} spotters</span>
      <div className="spotter-grid">{spotters.slice(0, limit).map((p) => <Panel key={p.username} onClick={() => onOpenProfile(p.username)} className="spotter-card">
        <div className="spotter-head"><div><b>{p.displayName}</b><small className="muted">@{p.username}</small></div>{p.currentStreak > 1 && <Tag tone="accent">Latest streak · {p.currentStreak}d</Tag>}</div>
        {p.bio && <p className="muted small spotter-bio">{p.bio}</p>}
        <div className="spotter-stats"><span><b className="mono">{p.totalLogs}</b><small>logs</small></span><span><b className="mono">{p.uniqueBuses}</b><small>buses</small></span><span><b className="mono">{p.uniqueLines}</b><small>lines</small></span></div>
        <small className="muted mono">Last log {p.lastActive || "—"}</small>
      </Panel>)}
        {spotters.length > limit && <button type="button" className="button button-ghost" onClick={more}>Show more spotters ({spotters.length - limit} remaining)</button>}
        {!spotters.length && <p className="empty-row">{query ? "No spotters match that search." : "No public profiles yet. Turn on public statistics in Settings to be the first."}</p>}
      </div>
    </>}
  </>;
}

/** A spotter's public stats page (#/u/username), the same breakdown as the app's Stats screen. Keyed by username. */
export function PublicProfileView({ networkId, username, onBack }: { networkId:string; username: string; onBack: () => void }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { publicProfile(username,networkId).then(setProfile).catch((e) => setError(e instanceof Error ? e.message : "Profile not found")); }, [username,networkId]);

  if (error) return <><ScreenHeader title={`@${username}`}><IconButton icon="back" label="Back" onClick={onBack} /></ScreenHeader>
    <EmptyState icon="user" title="Profile not available" subtitle="This spotter does not exist or keeps their statistics private." action="Back to community" onAction={onBack} /></>;
  if (!profile) return <><ScreenHeader title={`@${username}`}><IconButton icon="back" label="Back" onClick={onBack} /></ScreenHeader><Panel><div className="progress-indeterminate" role="status"><span className="sr-only">Loading profile…</span></div></Panel></>;

  const sizes = profile.sizes ?? [{label:"Single",value:profile.singleBuses},{label:"Double",value:profile.doubleBuses},
    {label:"Unknown",value: Math.max(0,profile.totalLogs-profile.singleBuses-profile.doubleBuses)}];
  const share = () => { void navigator.clipboard?.writeText(window.location.href).then(() => toast("Profile link copied")); };
  return <>
    <ScreenHeader title={profile.displayName} subtitle={`@${profile.username}${profile.firstLog ? ` · logging since ${profile.firstLog}` : ""}`}>
      <IconButton icon="upload" label="Copy profile link" onClick={share} /><IconButton icon="back" label="Back" onClick={onBack} />
    </ScreenHeader>
    {profile.bio && <p className="profile-bio">{profile.bio}</p>}
    <div className="tile-row four">
      <MetricTile label="Logs" value={profile.totalLogs} caption="logged" />
      <MetricTile label="Vehicles" value={profile.uniqueBuses} caption="distinct garage no." />
      <MetricTile label="Repeat rate" value={`${profile.repeatRatePercent}%`} progress={profile.repeatRatePercent / 100} />
      <MetricTile label="Latest streak" value={`${profile.currentStreak}d`} caption="consecutive days" accent={profile.currentStreak > 1} />
    </div>
    <Panel><Eyebrow tone="muted">Last 30 days</Eyebrow><ActivityStrip points={profile.daily} /></Panel>
    <div className="stats-columns">
      <div className="stack">
        {profile.topLines.length > 0 && <section><SectionLabel title="Line choices" /><Panel><RankedRows points={profile.topLines} total={profile.totalLogs} labelPrefix="Line " /></Panel></section>}
        {profile.topModels.length > 0 && <section><SectionLabel title="Model choices" /><Panel><RankedRows points={profile.topModels} total={profile.totalLogs} color="var(--accent)" /></Panel></section>}
        {profile.topBuses.length > 0 && <section><SectionLabel title="Most logged buses" /><Panel><RankedRows points={profile.topBuses} total={profile.totalLogs} color="var(--primary-light)" labelPrefix="#" /></Panel></section>}
        {profile.garageRanges.length > 0 && <section><SectionLabel title="Fleet ranges" /><Panel><RankedRows points={profile.garageRanges} total={profile.totalLogs} color="var(--primary-light)" /></Panel></section>}
      </div>
      <div className="stack">
        {sizes.some(p => p.label !== "Unknown" && p.value > 0) && <section><SectionLabel title="Vehicle size" /><Panel><SegmentedBar segments={sizes.map((p,i) => ({ ...p, color:p.label === "Unknown" ? "var(--border)" : ["var(--primary)","var(--accent)","var(--primary-light)"][i%3] }))} /></Panel></section>}
        {profile.weekdayActivity.some((p) => p.value > 0) && <section><SectionLabel title="Weekly rhythm" /><Panel><ColumnChart points={profile.weekdayActivity} height={110} /></Panel></section>}
        {profile.monthlyActivity.length > 0 && <section><SectionLabel title="Monthly volume" /><Panel><ColumnChart points={profile.monthlyActivity} height={110} /></Panel></section>}
        <section><SectionLabel title="Records" /><Panel flush className="kv-panel">
          <KeyValueRow label="Busiest month" value={longMonth(profile.busiestMonthLabel)} note={`${profile.busiestMonthCount} logs`} />
          <KeyValueRow label="Lines logged" value={profile.uniqueLines} />
          <KeyValueRow label="Longest break" value={`${profile.longestGapDays} days`} note="between two log dates" />
        </Panel></section>
      </div>
    </div>
    <SectionLabel title="Recent logs" />
    <Panel flush>{profile.recentLogs.map((log) => <RideRow key={log.id} entry={log} detail={log.garageNumber ? modelOf(log) : log.busModel || log.lineTitle} trailing={log.dateOfSighting} />)}</Panel>
  </>;
}
