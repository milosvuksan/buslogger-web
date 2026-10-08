"use client";

import { useCallback, useEffect, useState } from "react";
import { cloud } from "../lib/cloud";
import { useBusLogger } from "../lib/useBusLogger";
import Community, { PublicProfileView } from "./Community";
import Overview from "./Overview";
import RideDialog from "./RideDialog";
import Rides, { CreateJournalDialog } from "./Rides";
import Settings, { statusLabel, statusTone } from "./Settings";
import Stats from "./Stats";
import { Icon, ToastHost } from "./ui";

type Route =
  | { tab: "overview" } | { tab: "rides"; garage: string | null } | { tab: "stats" } | { tab: "community" }
  | { tab: "profile"; username: string } | { tab: "settings" };

function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  switch (parts[0]) {
    case "rides": return { tab: "rides", garage: parts[1] === "bus" && parts[2] ? parts[2] : null };
    case "stats": return { tab: "stats" };
    case "community": return { tab: "community" };
    case "u": return parts[1] ? { tab: "profile", username: parts[1] } : { tab: "community" };
    case "settings": return { tab: "settings" };
    default: return { tab: "overview" };
  }
}

const NAV = [
  { tab: "overview", label: "Overview", icon: "overview" },
  { tab: "rides", label: "Rides", icon: "bus" },
  { tab: "stats", label: "Stats", icon: "stats" },
  { tab: "community", label: "Community", icon: "community" },
  { tab: "settings", label: "Settings", icon: "settings" },
] as const;

export default function BusLoggerApp() {
  const logger = useBusLogger();
  const [route, setRoute] = useState<Route>({ tab: "overview" });
  const [selectedJournal, setSelectedJournal] = useState<string | null>(null);
  const [logInto, setLogInto] = useState<string | null>(null);
  const [creating, setCreating] = useState<"plain" | "then-log" | null>(null);

  useEffect(() => {
    cloud.start();
    const sync = () => setRoute(parseRoute(window.location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const go = useCallback((hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash; else setRoute(parseRoute(hash));
    window.scrollTo({ top: 0 });
  }, []);

  const openLog = useCallback((journalId?: string) => {
    if (!logger.journals.length) { setCreating("then-log"); return; }
    setLogInto(journalId ?? logger.defaultJournalId ?? logger.journals[0].id);
  }, [logger.journals, logger.defaultJournalId]);

  const openBus = (garage: string) => {
    const owner = logger.journals.find((j) => j.entries.some((e) => e.garageNumber === garage));
    if (owner) setSelectedJournal(owner.id);
    go(`#/rides/bus/${encodeURIComponent(garage)}`);
  };

  const active = route.tab === "profile" ? "community" : route.tab;
  const session = logger.session;
  const tone = statusTone(logger.syncState, !!session);

  return <div className="app">
    <header className="site-header">
      <a className="brand" href="#/overview" aria-label="BusLogger overview">Bus<b>Logger</b></a>
      <nav className="top-nav" aria-label="Main">{NAV.map((item) => <a key={item.tab} href={`#/${item.tab}`} className={active === item.tab ? "active" : ""} aria-current={active === item.tab ? "page" : undefined}>{item.label}</a>)}</nav>
      <div className="header-actions">
        {logger.ready && (session
          ? <a className="account-chip" href="#/settings" title={statusLabel(logger.syncState, true)}><i className={`dot ${tone}`} /><span>{session.record.username || session.record.display_name || session.record.email}</span>{logger.conflicts.length > 0 && <b className="badge warning">{logger.conflicts.length}</b>}</a>
          : <a className="account-chip" href="#/settings"><i className="dot muted" /><span>Sign in</span></a>)}
        <button type="button" className="button button-primary header-log" onClick={() => openLog(route.tab === "rides" ? selectedJournal ?? undefined : undefined)}><Icon name="plus" size={16} /><span>Log ride</span></button>
      </div>
    </header>

    <main className="page" id="main">
      {!logger.ready ? <div className="page-loading"><div className="progress-indeterminate" /></div>
        : route.tab === "overview" ? <Overview logger={logger} onLog={() => openLog()} onCreateJournal={() => setCreating("plain")} onOpenRides={() => go("#/rides")} onOpenStats={() => go("#/stats")} onOpenCommunity={() => go("#/community")} onOpenBus={openBus} />
        : route.tab === "rides" ? <Rides logger={logger} journalId={selectedJournal} onSelectJournal={setSelectedJournal} garage={route.garage} onOpenBus={(g) => go(g ? `#/rides/bus/${encodeURIComponent(g)}` : "#/rides")} onLog={(id) => openLog(id)} onCreateJournal={() => setCreating("plain")} />
        : route.tab === "stats" ? <Stats logger={logger} />
        : route.tab === "community" ? <Community signedIn={!!session?.record.verified} isPublic={!!session?.record.is_public} onOpenProfile={(u) => go(`#/u/${encodeURIComponent(u)}`)} onOpenSettings={() => go("#/settings")} />
        : route.tab === "profile" ? <PublicProfileView key={route.username} username={route.username} onBack={() => go("#/community")} />
        : <Settings logger={logger} onOpenProfile={(u) => go(`#/u/${encodeURIComponent(u)}`)} />}
    </main>

    <nav className="bottom-nav" aria-label="Main">{NAV.map((item) => <a key={item.tab} href={`#/${item.tab}`} className={active === item.tab ? "active" : ""} aria-current={active === item.tab ? "page" : undefined}><i /><Icon name={item.icon} size={21} /><span>{item.label}</span></a>)}</nav>
    <button type="button" className="fab" aria-label="Log a ride" onClick={() => openLog(route.tab === "rides" ? selectedJournal ?? undefined : undefined)}><Icon name="plus" size={24} /></button>

    {logInto && <RideDialog logger={logger} journalId={logInto} onClose={() => setLogInto(null)} />}
    {creating && <CreateJournalDialog logger={logger} onClose={() => setCreating(null)} onCreated={(journal) => { setSelectedJournal(journal.id); const then = creating === "then-log"; setCreating(null); if (then) setLogInto(journal.id); }} />}
    <ToastHost />
  </div>;
}
