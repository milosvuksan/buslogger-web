"use client";

import { useMemo, useState, type ReactNode } from "react";
import { buildDailyActivity, buildHomeStats, buildRidePeriods, dayNumber, durationLabel, inDateRange, percent, todayIso, weekdayOf } from "../lib/analytics";
import { cityName, lineKey, NS } from "../lib/identity";
import { modeLabel } from "../lib/fleet.js";
import { kindLabels, sightingSortKey } from "../lib/store";
import type { BusLogger } from "../lib/useBusLogger";
import type { JournalEntry } from "../lib/types";
import RideDialog, { type RidePrefill } from "./RideDialog";
import OpenLogs, { LineBadge, type OpenLog } from "./OpenLogs";
import { Icon, Modal, ScreenHeader, useShowMore } from "./ui";

type Props = {
  logger: BusLogger;
  children: ReactNode;
  onLog: () => void;
  onCreateJournal: () => void;
  onRepeat: (journalId:string, choice: RidePrefill) => void;
  onOpenRides: (journalId?: string) => void;
  onOpenStats: () => void;
  onOpenCommunity: () => void;
};

type Commute = OpenLog & { count: number };
function commuteOptions(done: OpenLog[]) {
  const groups = new Map<string, Commute>();
  for (const log of done) {
    const e = log.entry, stop = e.boardingStation;
    if (e.entryKind !== "ride" || !stop || !e.lineNumber.trim()) continue;
    const direction = stop.routeVariantId ?? stop.directionId ?? e.lineTitle;
    const key = JSON.stringify([lineKey(e).toUpperCase(), e.routeId, stop.stationId, direction, stop.sequence]);
    const previous = groups.get(key);
    if (previous) previous.count++;
    else groups.set(key, {...log, count:1});
  }
  return [...groups.values()].sort((a,b) => b.count-a.count);
}

function Destination({ entry, commute }: {entry: JournalEntry; commute?:boolean}) {
  const from = entry.boardingStation?.nameSnapshot;
  const to = entry.exitStation?.nameSnapshot;
  const title = entry.lineTitle.trim().split(/ → | - | – /).at(-1);
  const end = commute ? title || to : to;
  const fallback = entry.busModel || title || modeLabel(entry.mode || "bus");
  return <span className="dash-destination">
    {from || end || fallback}
    {from && end && from !== end && <><Icon name="arrow" size={16}/>{end}</>}
  </span>;
}

function RepeatCommute({ choices, onRepeat }: {choices: Commute[]; onRepeat:Props["onRepeat"]}) {
  const [showList, setShowList] = useState(false);
  const [limit, setLimit] = useState(20);
  const more = useShowMore(limit,".dash-commute", () => setLimit(n => n + 20));
  if (!choices.length) return null;
  function repeat({entry, journalId}:Commute) {
    const {networkId = NS, mode = "bus", routeId, lineNumber, lineTitle, boardingStation} = entry;
    setShowList(false);
    onRepeat(journalId, {networkId, mode, routeId, lineNumber, lineTitle, boardingStation:boardingStation ?? undefined});
  }
  return <>
    <div className="dash-repeat">
      <button type="button" className="dash-link" aria-label="Repeat commute" onClick={() => setShowList(true)}>
        <Icon name="history" size={17}/> Repeat commute
        <span className="dash-badges">{choices.slice(0,3).map(({entry}) => <LineBadge key={entry.id} entry={entry}/>)}</span>
        <Icon name="right" size={16}/>
      </button>
      {choices.slice(0,2).map(item => <button type="button" key={item.entry.id} className="dash-quick" onClick={() => repeat(item)}>
        <LineBadge entry={item.entry}/><Destination entry={item.entry} commute/>
      </button>)}
    </div>
    {showList && <Modal title="Repeat commute" subtitle="Start with a previous line and boarding stop. Check the details before saving." onClose={() => setShowList(false)}>
      {choices.slice(0,limit).map(item => <button type="button" className="dash-commute" key={item.entry.id} onClick={() => repeat(item)}>
        <LineBadge entry={item.entry}/><span><Destination entry={item.entry} commute/>
          <small>{cityName(item.entry.networkId || NS)} · {modeLabel(item.entry.mode || "bus")} · {item.count} {item.count===1?"ride":"rides"}</small>
        </span><Icon name="right" size={17}/>
      </button>)}
      {choices.length>limit && <button className="text-button" onClick={more}>Show more ({choices.length-limit} remaining)</button>}
    </Modal>}
  </>;
}

function dateLabel(date:string, today:string) {
  const day = dayNumber(date);
  if (day === null) return date;
  if (date === today) return "Today";
  if (day === dayNumber(today)! - 1) return "Yesterday";
  return new Date(day*86400000).toLocaleDateString("en-GB", {
    timeZone:"UTC", day:"numeric", month:"short", year:date.slice(0,4)===today.slice(0,4)?undefined:"numeric",
  });
}

function RecentEntry({entry:e, today, onClick}: {entry:JournalEntry;today:string;onClick:()=>void}) {
  const start = e.timeOfSighting?.slice(0,5), end = e.exitTime?.slice(0,5);
  const duration = e.entryKind==="ride" && durationLabel(e.timeOfSighting || "", e.exitTime || "", !!e.exitNextDay);
  return <button type="button" className="dash-entry" onClick={onClick}>
    <LineBadge entry={e}/>
    <span className="dash-details">
      <Destination entry={e}/>
      <small><Icon name={e.entryKind==="sighting"?"eye":"bus"} size={15}/>
        {e.garageNumber ? "#"+e.garageNumber : modeLabel(e.mode || "bus")}
        <i/>{cityName(e.networkId || NS)}<i/>{dateLabel(e.dateOfSighting,today)}
      </small>
    </span>
    <span className="dash-when">
      {start || (end ? "Exit " : "—")}{end && <span className={start ? "dash-end" : ""}>{start && " – "}{end}{e.exitNextDay && " (+1)"}</span>}
      <small>{duration || kindLabels[e.entryKind || "unknown"]}</small>
    </span>
    <Icon name="right" size={17}/>
  </button>;
}

function Week({rides, today, onOpenStats}:{rides:JournalEntry[];today:string;onOpenStats:()=>void}) {
  const activity = buildDailyActivity(rides,7,today);
  const peak = Math.max(1,...activity.map(day => day.value));
  const totals = buildRidePeriods(rides.filter(e => inDateRange(e,"D7",today)), today).periods.find(p => p.label==="All time")!;
  return <section className="dash-panel">
    <div className="dash-heading"><h2>Last 7 days</h2><button type="button" className="dash-link" onClick={onOpenStats}>Stats <Icon name="right" size={16}/></button></div>
    <div className="dash-totals">
      <div><strong>{totals.rides}</strong>Rides</div>
      <div title={totals.coverage}><strong>{totals.duration}</strong>On board</div>
    </div>
    <div className="dash-chart">{activity.map(({label,value}) => <div key={label} title={label}>
      <b>{value}</b><span style={{height: 2 + value / peak * 68}}/>{weekdayOf(dayNumber(label)!)}
    </div>)}</div>
  </section>;
}

export default function Overview({ logger, onLog, onCreateJournal, onRepeat, onOpenRides, onOpenStats, onOpenCommunity, children }: Props) {
  const [editing, setEditing] = useState<OpenLog>();
  const today = todayIso();
  const entries = logger.allEntries;
  const {done, commutes, rides, lines, stats} = useMemo(() => {
    const done = logger.journals.flatMap(j => j.entries.filter(e => !e.isOpen).map(entry => ({journalId:j.id,entry})))
      .sort((a,b) => sightingSortKey(b.entry).localeCompare(sightingSortKey(a.entry)));
    const rides = entries.filter(e => e.entryKind === "ride" && e.dateOfSighting <= today && dayNumber(e.dateOfSighting) !== null);
    const counts = new Map<string,{entry:JournalEntry;count:number}>();
    for (const entry of rides) {
      const key = lineKey(entry).toUpperCase();
      if (!key) continue;
      const row = counts.get(key);
      if (row) row.count++;
      else counts.set(key,{entry,count:1});
    }
    return {done, commutes:commuteOptions(done), rides, lines:[...counts.values()].sort((a,b)=>b.count-a.count).slice(0,3), stats:buildHomeStats(entries)};
  }, [logger.journals, entries, today]);
  const hasOpenLog = logger.journals.some(j => j.entries.some(e => e.isOpen));
  const journals = logger.journals.length;
  const date = new Date(today+"T12:00").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  return <div className="dashboard">
    <ScreenHeader title="Overview" subtitle={date}>{children}</ScreenHeader>
    {hasOpenLog ? <OpenLogs logger={logger} feature onEdit={setEditing}/> :
      <section className="dash-feature dash-intro">
        <div className="dash-info">
          <span className="dash-status"><Icon name="book" size={17}/> Your logbook</span>
          <h2>{entries.length ? "Ready for the next ride?" : journals ? "No rides yet" : "Start logging"}</h2>
          <p>Save a ride or a vehicle you spotted.</p>
          <button type="button" className="button button-primary" onClick={journals ? onLog : onCreateJournal}><Icon name="plus"/>
            {journals ? entries.length ? "Log entry" : "Log first ride" : "Create collection"}
          </button>
        </div>
        {!!entries.length && <div className="dash-lifetime">{[[stats.totalLogs,"Entries"],[stats.uniqueBuses,"Vehicles"],[stats.uniqueLines,"Lines"]].map(([value,label]) =>
          <span key={label}><strong>{value}</strong>{label}</span>)}</div>}
      </section>}
    <RepeatCommute choices={commutes} onRepeat={onRepeat}/>
    {!!entries.length && <div className="dash-columns">
      <div className="dash-stack">
        <section className="dash-panel">
          <div className="dash-heading"><h2>Recent entries</h2><button type="button" className="dash-link" onClick={() => onOpenRides()}>View all <Icon name="right" size={16}/></button></div>
          {done.slice(0,6).map(item => <RecentEntry key={item.entry.id} entry={item.entry} today={today} onClick={() => setEditing(item)}/>)}
          {!done.length && <p className="dash-empty">Your completed rides and sightings will appear here.</p>}
        </section>
        {journals>1 && <section className="dash-panel">
          <div className="dash-heading"><h2>Collections</h2></div>
          {logger.journals.map(j => <button type="button" className="collection-row" key={j.id} onClick={() => onOpenRides(j.id)}>
            <i className={j.id===logger.defaultJournalId?"default":""}/><span>{j.name}</span><b>{j.entries.length}</b><small>{percent(j.entries.length,entries.length)}%</small>
          </button>)}
        </section>}
      </div>
      <aside className="dash-stack">
        <Week rides={rides} today={today} onOpenStats={onOpenStats}/>
        <section className="dash-panel">
          <div className="dash-heading"><h2>Top lines</h2></div>
          {lines.map(({entry,count}) => <div className="dash-rank" key={entry.id}>
            <LineBadge entry={entry}/><strong>{entry.lineTitle || cityName(entry.networkId || NS)}</strong><span>{count} {count===1?"ride":"rides"}</span>
          </div>)}
          {!lines.length && <p className="dash-empty">Log a ride with a line to see your rankings.</p>}
        </section>
      </aside>
    </div>}
    {!entries.length && !logger.session && <section className="dash-panel dash-guest">
      <div><h2>Saved in this browser</h2><p>Sign in through Settings to merge your guest logbook and sync with other devices.</p></div>
      <button type="button" className="dash-link" onClick={onOpenCommunity}><Icon name="community"/> See what others log</button>
    </section>}
    {editing && <RideDialog logger={logger} {...editing} onClose={() => setEditing(undefined)} onDeleted={() => setEditing(undefined)}/>}
  </div>;
}
