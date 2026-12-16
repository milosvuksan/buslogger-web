"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cloud } from "../lib/cloud";
import { useBusLogger, type BusLogger } from "../lib/useBusLogger";
import Community, { PublicProfileView } from "./Community";
import Overview from "./Overview";
import OpenLogs from "./OpenLogs";
import RideDialog, { type RidePrefill } from "./RideDialog";
import Routes from "./Routes";
import CityHubs from "./CityHubs";
import { guideTarget, type GuideTarget, type GuideReturn } from "../lib/guide-links";
import { useFleet } from "../lib/useFleet";
import Rides, { CreateJournalDialog } from "./Rides";
import Settings, { statusLabel, statusTone } from "./Settings";
import Stats from "./Stats";
import { NetworkChoice } from "./Networks";
import { cityName, BG, NS, groupKey } from "../lib/identity";
import { modes, visibleJournals } from "../lib/networks";
import { Icon, ToastHost, PillRow, Pill } from "./ui";

type Route =
  | { tab: "cities"; city:string; target?:GuideTarget; resume?:GuideReturn } | { tab: "overview" } | { tab: "rides"; garage: string | null } | { tab: "routes"; city?:string; line?:string; mode?:string; variant?:string } | { tab: "stats"; weekly?: boolean } | { tab: "community" }
  | { tab: "profile"; username: string } | { tab: "settings" };

function parseRoute(hash: string): Route {
  let parts: string[];
  try { parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent); }
  catch { return { tab: "overview" }; }
  switch (parts[0]) {
    case "rides": return { tab: "rides", garage: parts[1] === "bus" && parts[2] ? parts[2] : null };
    case "cities": return { tab:"cities", city:parts[1] === BG ? BG : NS, target:guideTarget(parts.slice(2)) };
    case "routes": return { tab:"routes", city:[NS,BG].includes(parts[1]) ? parts[1] : undefined,
      line:parts[2], mode:parts[3], variant:parts[4] };
    case "stats": return { tab: "stats", weekly: parts[1] === "last7" };
    case "community": return { tab: "community" };
    case "u": return parts[1] ? { tab: "profile", username: parts[1] } : { tab: "community" };
    case "settings": return { tab: "settings" };
    default: return { tab: "overview" };
  }
}

const NAV = [
  { tab: "overview", label: "Overview", icon: "overview" },
  { tab: "rides", label: "Logbook", icon: "book" },
  { tab: "routes", label: "Routes", icon: "routes" },
  { tab: "stats", label: "Stats", icon: "stats" },
  { tab: "community", label: "Community", icon: "community" },
  { tab: "settings", label: "Settings", icon: "settings" },
] as const;

function ThemeButton({ ready }: { ready: boolean }) {
  const [light, setLight] = useState(() => {
    try { return localStorage.getItem("buslogger:theme") === "light"; } catch { return false; }
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f5f7fb" : "#0d1117");
  }, [light]);
  const label = ready && light ? "Switch to dark mode" : "Switch to light mode";
  return <button type="button" aria-label={label} title={label} className="shell-tool" onClick={() => {
    try { localStorage.setItem("buslogger:theme", light ? "dark" : "light"); } catch { /* Current session only. */ }
    setLight(!light);
  }}><Icon name={ready && light ? "moon" : "sun"} size={21}/></button>;
}

export default function BusLoggerApp() {
  const logger = useBusLogger();
  useEffect(() => { cloud.start(); }, []);
  // Discard open editors and collection choices when a session changes in any tab.
  return <Logbook key={logger.namespace} logger={logger} />;
}

function Logbook({ logger: source }: { logger: BusLogger }) {
  const [route, setRoute] = useState<Route>({ tab: "overview" });
  const [filter, setFilter] = useState("all");
  const [mode, setMode] = useState("");
  const [publicCity, setPublicCity] = useState("all");
  const routeKey = "buslogger:routes:" + source.namespace;
  const [lastRoute, setLastRoute] = useState(() => { try { return localStorage.getItem(routeKey) || ""; } catch { return ""; } });
  const prefs = source.prefs;
  const current = prefs.enabled.includes(filter) ? filter : "all";
  const cities = current === "all" ? (mode && mode !== "bus" && prefs.enabled.includes(BG) ? [BG] : prefs.enabled) : [current];
  const routesCity = route.tab === "routes" && route.city ? route.city :
    prefs.enabled.includes(lastRoute) ? lastRoute : prefs.defaultNetwork;
  const publicPage = route.tab === "cities" || (route.tab === "routes" && !!route.city);
  const publicTarget = route.tab === "cities" ? route.city : routesCity;
  const preview = publicPage && (!prefs.enabled.includes(publicTarget) || source.onboarding);
  const activeMode = cities.includes(BG) ? mode : "";
  const activeNetwork = publicPage ? publicTarget : route.tab === "routes" ? routesCity : cities.length === 1 ? cities[0] :
    activeMode && activeMode !== "bus" ? BG : prefs.defaultNetwork;
  const journals = visibleJournals(source.fullJournals,cities,activeMode);
  const fallback = [prefs.defaults[activeNetwork],source.defaultJournalId].map(id => journals.find(j => j.id === id && (!j.networkId || j.networkId === activeNetwork))).find(Boolean)
    ?? journals.find(j => !j.networkId || j.networkId === activeNetwork);
  const logger:BusLogger = {...source, activeNetwork,activeMode, journals,allEntries:journals.flatMap(j => j.entries),defaultJournalId:fallback?.id ?? null};
  const selectionKey = `buslogger:collection:${logger.namespace}`;
  const [selectedJournal, setSelectedJournal] = useState<string | null>(() => {
    try { return sessionStorage.getItem(selectionKey); } catch { return null; }
  });
  useEffect(() => {
    if (selectedJournal) {
      try { sessionStorage.setItem(selectionKey, selectedJournal); } catch { /* In-memory selection still works. */ }
    }
  }, [selectedJournal, selectionKey]);
  const [statsScope, setStatsScope] = useState<string | null>(null);
  const [logInto, setLogInto] = useState<{ journalId: string; garage?: string } | null>(null);
  const [sightingFilter, setSightingFilter] = useState(false);
  const [prefill, setPrefill] = useState<RidePrefill>();
  const [creating, setCreating] = useState<"plain" | "then-log" | null>(null);

  // Keep private search state in this account's memory. Framework routers may
  // replace history.state while handling Back, so never write our own state there.
  const visits = useRef(new Map<string, GuideReturn>());
  function visitKey() {
    const navigation = (window as Window & {navigation?:{currentEntry?:{key:string}}}).navigation;
    return navigation?.currentEntry?.key || window.location.hash;
  }
  function rememberGuide(view: GuideReturn) {
    const saved = visits.current;
    const key = visitKey();
    saved.delete(key);
    saved.set(key,view);
    if (saved.size > 16) saved.delete(saved.keys().next().value!);
  }
  useEffect(() => {
    const sync = (event?: HashChangeEvent) => {
      const next = parseRoute(window.location.hash);
      if (next.tab === "cities" && event && parseRoute(new URL(event.oldURL).hash).tab === "routes") {
        next.resume = visits.current.get(visitKey());
      }
      setRoute(next);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const main = useRef<HTMLElement>(null);
  const bottomNav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = bottomNav.current!;
    // Allow enlarged navigation labels to wrap while keeping the map and
    // keyboard focus clear of the actual bar, including the safe area.
    const measure = () => {
      const safe = parseFloat(getComputedStyle(nav).paddingBottom) || 0;
      document.documentElement.style.setProperty("--bottom-nav", Math.max(0,nav.offsetHeight-safe) + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--bottom-nav");
    };
  }, []);

  useEffect(() => {
    const current = main.current?.querySelector("h1");
    if (!current) return;
    document.title = current.textContent + " · BusLogger";
    if (!window.location.hash || document.querySelector('[aria-modal="true"]')) return;
    if (route.tab === "cities" && route.resume) return;
    window.scrollTo({ top: 0 });
    current.focus({ preventScroll: true });
  }, [route, logger.ready]);

  const go = useCallback((hash: string, replace = false) => {
    if (replace) window.history.replaceState(window.history.state, "", hash);
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute(parseRoute(hash));
  }, []);

  function openLog(journalId?: string, garage?: string, suggestion?: RidePrefill) {
    const existing = garage ? logger.allEntries.find(e => groupKey(e) === garage) : undefined;
    const chosen = journals.find(j => j.id === journalId);
    const network = suggestion?.networkId || (existing ? existing.networkId || NS : chosen?.networkId || activeNetwork);
    const matches = source.fullJournals.filter(j => !j.networkId || j.networkId === network);
    const target = [journalId, prefs.defaults[network], source.defaultJournalId].map(id => matches.find(j => j.id === id)).find(Boolean) || matches[0];
    const kind = route.tab === "rides" && sightingFilter ? {entryKind:"sighting" as const} : {};
    setPrefill(existing ? {...kind,networkId:network,mode:existing.mode,operatorId:existing.operatorId,garageNumber:existing.garageNumber,
      ...(!existing.garageNumber ? {lineNumber:existing.lineNumber,lineTitle:existing.lineTitle,routeId:existing.routeId} : {})}
      : {...kind,networkId:network,mode:publicPage ? undefined : activeMode || undefined,...suggestion});
    if (!target) { setCreating("then-log"); return; }
    setLogInto({ journalId:target.id });
  }

  function showMap(city:string, line:string, mode:string, variant?:string) {
    if (prefs.enabled.includes(city)) {
      setLastRoute(city);
      try { localStorage.setItem(routeKey,city); } catch { /* Session only. */ }
    }
    go("#/routes/" + [city,line,mode,variant || ""].map(encodeURIComponent).join("/"));
  }
  function logHere() {
    if (preview) go("#/settings");
    else openLog(logTarget ?? undefined,undefined,publicPage ? {networkId:publicTarget} : undefined);
  }
  const openRides = (journalId?: string, garage?: string) => {
    if (journalId) setSelectedJournal(journalId);
    go(garage ? `#/rides/bus/${encodeURIComponent(garage)}` : "#/rides");
  };

  const currentJournal = logger.journals.find((j) => j.id === selectedJournal)?.id ?? logger.defaultJournalId;
  const active = route.tab === "profile" ? "community" : route.tab === "cities" ? "routes" : route.tab;
  const session = logger.session;
  const tone = statusTone(logger.syncState, !!session);

  const logTarget = route.tab === "rides" ? currentJournal : route.tab === "stats" ? statsScope : null;
  function navLink(item: typeof NAV[number]) {
    return <a key={item.tab} href={`#/${item.tab}`} className={active === item.tab ? "active" : ""} aria-current={active === item.tab ? "page" : undefined}
      title={item.label} aria-label={item.label}><Icon name={item.icon} size={20}/><span>{item.label}</span></a>;
  }
  const dashboard = route.tab === "overview";
  const action = <button type="button" aria-label={preview ? "Network settings" : "Log ride"} className="button button-primary header-log" onClick={logHere}>
    <Icon name={preview ? "settings" : "plus"} size={19} /><span>{preview ? "Choose networks" : "Log entry"}</span>
  </button>;
  return <div className="app" data-tab={active}>
    <button type="button" className="skip-main" onClick={() => main.current?.focus()}>Skip to content</button>
    <header className="site-header">
      <a className="brand" href="#/overview" aria-label="BusLogger overview">Bus<b>Logger</b></a>
      <nav className="top-nav" aria-label="Main">{NAV.slice(0,5).map(navLink)}</nav>
      <div className="header-actions">
        {!dashboard && action}
        <div className="compact-community">{navLink(NAV[4])}</div>
        <ThemeButton ready={logger.ready}/>
        {navLink(NAV[5])}
        {logger.ready && (session
          ? <a className="account-chip" href="#/settings" title={statusLabel(logger.syncState, true)} aria-label={`Account settings · ${session.record.username || session.record.display_name || session.record.email} · ${statusLabel(logger.syncState, true)} · ${logger.conflicts.length} conflicts`}>
            <i className={`dot ${tone}`} />{(session.record.display_name || session.record.username || session.record.email).slice(0,2).toUpperCase()}{logger.conflicts.length > 0 && <b className="badge warning">{logger.conflicts.length}</b>}</a>
          : <a className="account-chip guest" aria-label="Sign in" title="Sign in" href="#/settings"><Icon name="user" size={18} /></a>)}
      </div>
    </header>

    <main ref={main} className="page" id="main" tabIndex={-1}>
      {source.onboarding && !publicPage && <NetworkChoice logger={source} onDone={() => {}}/>}
      {logger.ready && ["rides","stats","routes","profile","community"].includes(route.tab) && (() => {
        const shared = route.tab === "profile" || route.tab === "community";
        const map = route.tab === "routes";
        const available = shared ? [NS,BG] : map && preview ? [routesCity] : prefs.enabled;
        if (!shared && available.length === 1 && (map || available[0] === NS)) return null;
        const value = shared ? publicCity : map ? routesCity : current;
        return <div className="network-bar">
          <PillRow>{[...(!map && available.length > 1 ? ["all"] : []),...available].map(c =>
            <Pill key={c} label={c === "all" ? "All" : cityName(c)} selected={available.length === 1 || value === c} onClick={() => {
              if (shared) setPublicCity(c);
              else if (map) { go("#/routes"); setLastRoute(c); try {localStorage.setItem(routeKey,c);} catch { /* Use the current tab. */ } }
              else {setFilter(c);setMode("");if (route.tab === "rides") go("#/rides");}
            }}/>)}</PillRow>
          {!map && !shared && cities.includes(BG) && <select aria-label="Filter transport mode" value={activeMode} onChange={e => {setMode(e.target.value);if(route.tab === "rides") go("#/rides");}}>
            <option value="">All modes</option>{modes.map(([m,label]) => <option key={m} value={m}>{label}</option>)}
          </select>}
        </div>;
      })()}
      {logger.storageWarning && <p role="alert" className="notice warning">{logger.storageWarning}</p>}
      {logger.ready && !dashboard && !publicPage && route.tab !== "profile" && route.tab !== "community" && <OpenLogs logger={logger} />}
      {!logger.ready ? <div className="page-loading" role="status"><span className="sr-only">Opening logbook…</span><div className="progress-indeterminate" /></div>
        : route.tab === "overview" ? <Overview logger={logger} onLog={() => openLog()} onCreateJournal={() => setCreating("plain")}
          onRepeat={(journal, choice) => openLog(journal, undefined, choice)} onOpenRides={openRides}
          onOpenStats={() => { setStatsScope(null); go("#/stats/last7"); }} onOpenCommunity={() => go("#/community")}>
          {prefs.enabled.length === 1
            ? <span className="dash-city-name"><Icon name="pin" size={17}/>{cityName(prefs.enabled[0])}</span>
            : <label className="dash-city"><Icon name="pin" size={17}/>
            <select aria-label="City" value={current} onChange={e => {setFilter(e.target.value); setMode("");}}>
              <option value="all">All cities</option>
              {prefs.enabled.map(id => <option key={id} value={id}>{cityName(id)}</option>)}
            </select><Icon name="chevron" size={15}/>
          </label>}
          {cities.includes(BG) && <select aria-label="Filter transport mode" className="dash-mode" value={activeMode} onChange={e => setMode(e.target.value)}>
            <option value="">All modes</option>{modes.map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select>}
          {action}
        </Overview>
        : route.tab === "rides" ? <Rides onFilterKindChange={setSightingFilter} key={[currentJournal,current,activeMode].join(":")} logger={logger} journalId={currentJournal} onSelectJournal={setSelectedJournal} garage={route.garage} onOpenBus={(g, replace) => go(g ? `#/rides/bus/${encodeURIComponent(g)}` : "#/rides", replace)} onLog={openLog} onCreateJournal={() => setCreating("plain")} />
        : route.tab === "cities" ? <HubPage key={JSON.stringify([route.city,route.target])} networkId={route.city} enabled={!preview}
          target={route.target} resume={route.resume} onRemember={rememberGuide}
          onCity={city => go("#/cities/" + city)} onMap={showMap} onLog={suggestion => openLog(undefined,undefined,suggestion)} />
        : route.tab === "routes" ? <Routes networkId={routesCity} line={route.line} transportMode={route.mode} variant={route.variant} preview={preview}
          onLog={suggestion => preview ? go("#/settings") : openLog(undefined, undefined, {networkId:routesCity,...suggestion})} />
        : route.tab === "stats" ? <Stats key={String(route.weekly)} initialPeriod={route.weekly ? "last7" : undefined} logger={logger} scope={statsScope} setScope={setStatsScope} onReview={() => openRides(statsScope ?? undefined)} />
        : route.tab === "community" ? <Community key={publicCity} networkId={publicCity} signedIn={!!session?.record.verified} isPublic={!!session?.record.is_public} onOpenProfile={(u) => go(`#/u/${encodeURIComponent(u)}`)} onOpenSettings={() => go("#/settings")} />
        : route.tab === "profile" ? <PublicProfileView networkId={publicCity} key={route.username+publicCity} username={route.username} onBack={() => go("#/community")} />
        : <Settings logger={source} onOpenProfile={(u) => go(`#/u/${encodeURIComponent(u)}`)} />}
    </main>

    <nav ref={bottomNav} className="bottom-nav" aria-label="Main">
      {NAV.slice(0,2).map(navLink)}
      <button type="button" className="fab" aria-label={preview ? "Network settings" : "Log a ride"} onClick={logHere}>
        <Icon name={preview ? "settings" : "plus"} size={24}/>
      </button>
      {NAV.slice(2,4).map(navLink)}
    </nav>

    {logInto && <RideDialog logger={logger} journalId={logInto.journalId} initialGarage={logInto.garage} prefill={prefill} onClose={() => setLogInto(null)} />}
    {creating && <CreateJournalDialog logger={logger} requiredCity={creating === "then-log" ? prefill?.networkId : undefined} onClose={() => setCreating(null)} onCreated={(journal) => { setSelectedJournal(journal.id); const then = creating === "then-log"; setCreating(null); if (then && (!journal.networkId || journal.networkId === prefill?.networkId)) setLogInto({ journalId: journal.id }); }} />}
    <ToastHost key={route.tab} />
  </div>;
}

function HubPage(props: Omit<React.ComponentProps<typeof CityHubs>, "models" | "fleetStatus">) {
  const {catalog,status} = useFleet(props.networkId);
  return <CityHubs {...props} models={catalog.models.filter(m => m.status !== "preset")} fleetStatus={status + "."} />;
}
