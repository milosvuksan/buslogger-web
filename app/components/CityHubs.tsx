"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BG, NS, cityName } from "../lib/identity";
import { modes } from "../lib/networks";
import { offlineCatalog, stationSearchText, validateCatalog, type TransitCatalog } from "../lib/transit";
import type { RidePrefill } from "./RideDialog";
import type { FleetModel } from "../lib/fleet-catalog";
import { Icon, toast, useShowMore } from "./ui";
import { guideAddress, lineLink, modelLink, type GuideTarget, type GuideReturn } from "../lib/guide-links";
import "./hubs.css";

export type HubModel = FleetModel;
type Props = {
  networkId: string;
  models: HubModel[];
  fleetStatus?: string;
  enabled?: boolean;
  target?: GuideTarget;
  resume?: GuideReturn;
  onRemember?: (view: GuideReturn) => void;
  onCity: (networkId: string) => void;
  onMap?: (networkId: string, lineNumber: string, mode: string, variantId?: string) => void;
  onLog?: (prefill: RidePrefill) => void;
};
type Line = TransitCatalog["routes"][number];
type Variant = TransitCatalog["routeVariants"][number];
type Stop = TransitCatalog["stations"][number];
type Index = {
  stations: Map<string, Stop>;
  variants: Map<string, Variant>;
  rows: { line: Line; text: string; code: string }[];
};

const modeName = (id: string) => modes.find(([mode]) => mode === id)?.[1] || id;
const sizeName = (size: string) => size === "Single" ? "Standard" : size === "Double" ? "Articulated" : size || "Size unconfirmed";
const batch = 20;
const fmt = new Intl.NumberFormat("en");
const collator = new Intl.Collator("sr-Latn", { numeric: true, sensitivity: "accent" });

// Preserve Š/Č/Ć/Đ/Ž in exact codes. Stop names also accept unaccented spellings.
const serbian = new Map(Array.from("АБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШ", (char, i) =>
  [char, "A B V G D Đ E Ž Z I J K L LJ M N NJ O P R S T Ć U F H C Č DŽ Š".split(" ")[i]]));
const codeOf = (v: string) => Array.from(v.trim().normalize().toUpperCase(), c => serbian.get(c) ?? c).join("");

function indexCatalog(catalog: TransitCatalog): Index {
  const stations = new Map(catalog.stations.map(s => [s.id, s]));
  const names = new Map(catalog.stations.map(s => [s.id, stationSearchText(s.name + " " + s.searchText)]));
  const variants = new Map(catalog.routeVariants.map(v => [v.id, v]));
  const rows = [...catalog.routes].sort((a,b) => collator.compare(a.displayNumber, b.displayNumber)).map(line => {
    const stops = new Set(line.variantIds.flatMap(id => variants.get(id)?.stops.map(s => names.get(s.stationId)) ?? []));
    return { line, code: codeOf(line.displayNumber), text: stationSearchText(line.displayNumber + " " + line.name) + " " + [...stops].join(" ") };
  });
  return { stations, variants, rows };
}

function CityArt({ belgrade }: { belgrade: boolean }) {
  // Original skyline and vehicle drawings. The display is decorative, not a route assignment.
  return <svg className="hub-art" viewBox="0 0 430 140" aria-hidden="true" fill="none" strokeLinejoin="round">
    <circle cx={belgrade ? 333 : 310} cy="69" r="52" fill="currentColor" opacity=".09"/>
    <g stroke="currentColor" strokeWidth="1.5" opacity=".63">
      {belgrade ? <>
        <path d="M108 100 346 31 426 100M166 100 346 40 408 100M220 100 346 49 390 100M270 100 346 58 372 100M337 100 346 6 354 100" />
        <path d="M79 95V67H103V57H119V79H144V70H151V53H167V93M270 108h151M335 108v14m20-14v14" />
      </> : <>
        <path d="M28 98Q130 3 236 98M70 98V69M91 98V57M112 98V52M133 98V51M154 98V54M175 98V60M196 98V70"/>
        <path d="m228 106 58-31h39l20 9 8-7h54l21 22M271 81V62h23V35h19v28h46v15m-70-43q14-10 15-28 2 18 15 28Zm15-28V2M270 62h95l-9-11h-43m-39 11 10-12h10"/>
        <circle cx="303.5" cy="44" r="6" /><path d="M303.5 40v4l4 2M300 62v-7h7v7M335 67v6M346 67v6M374 86v6M390 86v6"/>
      </>}
      <path d="M0 100H430M220 122h67m12 0h113m-180 6h107m15 0h34m-107 6h91" />
    </g>
    <path d="M8 117h401" stroke="currentColor" strokeWidth="2"/>
    <g transform="translate(36,0)" stroke="#17233a" strokeWidth="2">
      {belgrade ? <path d="M72 65 97 49 76 37h29m-11 0h45" stroke="currentColor"/> :
        <rect x="45" y="60" width="65" height="7" rx="3" fill="#8ea4d6"/>}
      <path d="M8 66h158q10 0 13 9l9 21v10q0 5-6 5H6q-6 0-6-6V76q0-10 8-10Z" fill={belgrade ? "#cf4155" : "#3768d9"}/>
      <path d="M2 69h169l6 7 6 15H2Z" fill="#122039"/>
      <path d="M2 96h184v7H2Z" fill="#e3f1ff" stroke="none"/>
      {[7,31,55,79,103,127].map(x => <rect key={x} x={x} y="74" width="21" height="14" rx="2" fill="#6c90ad"/>)}
      <path d="M153 74h20l7 14h-27Z" fill="#a4d6df"/>
      <path d="M160 70h12M182 99h5" stroke="#ffe193" strokeWidth="3"/>
      {[55,127].map(x => <g key={x}><rect x={x} y="73" width="21" height="36" rx="1" fill="#293c54"/>
        <path d={`M${x+5} 77v27m11-27v27`} stroke="#7296ab" strokeWidth="6"/></g>)}
      {[32,151].map(x => <g key={x}><circle cx={x} cy="109" r="8" fill="#0d1117"/><circle cx={x} cy="109" r="4" fill="#c6dafa"/></g>)}
    </g>
  </svg>;
}

function GuideLink({ hash, label, kind }: { hash:string; label:string; kind:"Line" | "Model" }) {
  const [manual, setManual] = useState("");
  const address = typeof window === "undefined" ? hash : guideAddress(window.location, hash);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast(kind + " link copied");
    } catch {
      setManual(address);
    }
  };
  if (!hash) return null;
  return <div className="hub-share">
    <a href={typeof window !== "undefined" && window.location.search ? address : hash} aria-label={`${kind} link for ${label}`}>{kind} link</a>
    <button type="button" aria-label={`Copy ${kind.toLowerCase()} link for ${label}`} onClick={copy}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="8" y="8" width="12" height="13" rx="2"/><path d="M5 16h-1a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>
      </svg>
    </button>
    {manual && manual === address && <label>Copy this link
      <input type="text" value={manual} readOnly onFocus={e => e.target.select()}/>
    </label>}
  </div>;
}

type LineProps = {
  line: Line; index: Index; hub: Props; variant?: string;
  change: (variant?: string) => void;
};

function LineDetails({ line, index, hub, variant, change }: LineProps) {
  const choice = variant && line.variantIds.includes(variant) ? variant : line.variantIds[0];
  const route = index.variants.get(choice);
  const mode = line.mode || "bus";
  const direction = (id: string) => {
    const variant = index.variants.get(id);
    const last = variant?.stops.at(-1)?.stationId;
    const dir = variant?.directionId;
    const label = dir === "0" ? "A" : dir === "1" ? "B" : dir || String(line.variantIds.indexOf(id) + 1);
    return `${label} · ${last ? index.stations.get(last)?.name : line.name} (${variant?.stops.length ?? 0})`;
  };
  return <div className="hub-detail">
    <div className="hub-actions">
      {line.variantIds.length > 1 && <label>Direction
        <select value={choice} onChange={e => change(e.target.value)}>
          {line.variantIds.map(id => <option value={id} key={id}>{direction(id)}</option>)}
        </select>
      </label>}
      {hub.onMap && <button type="button" data-hub-map={line.id} className="button button-ghost"
        onClick={() => hub.onMap?.(hub.networkId, line.displayNumber, mode, choice)}><Icon name="routes"/>View map</button>}
      {hub.enabled && hub.onLog && <button type="button" className="button button-primary"
        onClick={() => hub.onLog?.({ networkId:hub.networkId, mode, routeId:line.id, lineNumber:line.displayNumber, lineTitle:line.name })}><Icon name="plus"/>Log ride</button>}
      <GuideLink kind="Line" hash={lineLink(hub.networkId, line, choice)} label={line.displayNumber}/>
    </div>
    {variant && variant !== choice && <p>The shared direction has changed. Showing the first available direction.</p>}
    {mode === "bg_voz" && <p>Stops vary by train. A train marking is optional when logging BG Voz.</p>}
    {hub.networkId === BG && ["860Š","26L"].includes(line.displayNumber) && <p>Service changes have been reported. <a href="https://www.bgprevoz.rs/linije/aktuelne-izmene">Check current notices</a> before travelling.</p>}
    {route && <ol className="hub-stops" key={route.id} aria-label="Stops in travel order">
      {route.stops.map(({ sequence, stationId }) => {
        const stop = index.stations.get(stationId);
        return <li key={sequence}>{stop?.name}
          {stop?.stopCode && <small> #{stop.stopCode}</small>}
          {stop?.identityPrecision === "approximate_point" && <small> (approximate)</small>}
        </li>;
      })}
    </ol>}
  </div>;
}

function ModelSource({ model }: { model: HubModel }) {
  let url: URL;
  try { url = new URL(model.source); }
  catch { return null; }
  if (url.protocol !== "https:") return null;
  const domain = url.hostname.replace(/^www\./, "");
  return <a href={url.href} target="_blank" rel="noopener noreferrer"
    aria-label={`${domain} source for ${model.name} (opens in a new tab)`}>{domain}</a>;
}

function Sources({ bg }: { bg: boolean }) {
  return <details className="hub-sources">
    <summary>Sources and coverage</summary>
    {bg ? <>
      <p>Grad Beograd, Sekretarijat za javni prevoz. The bundled 5 November 2026 <a href="https://data.gov.rs/sr/datasets/gradski-javni-prevoz-u-beogradu-gtfs/">urban</a> and <a href="https://data.gov.rs/sr/datasets/prigradski-javni-prevoz-u-u-beogradu-gtfs/">suburban</a> feeds were combined and supplemented under the <a href="https://data.gov.rs/sr/terms/">Serbian Open Data License</a>. Some station matches are approximate.</p>
      <p>Supplementary coordinates © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. Check <a href="https://www.bgprevoz.rs/linije/aktuelne-izmene">current service changes</a> and <a href="https://srbijavoz.rs/novi-red-voznje-srbijavoza-stupa-na-snagu/">BG Voz corridors</a> before travelling.</p>
      <p>Background on <a href="https://en.wikipedia.org/wiki/Transport_in_Belgrade">transport in Belgrade</a> from Wikipedia. GSP is one of several operators.</p>
    </> : <p>The <a href="https://gspns.rs/mreza">JGSP route network</a> shows each route direction separately. Similar stops may share a name. For background, see <a href="https://en.wikipedia.org/wiki/JGSP_Novi_Sad">JGSP Novi Sad on Wikipedia</a>.</p>}
    <p>The model list covers documented vehicles, including older types. It does not establish today’s fleet size or assign vehicles to specific lines.</p>
  </details>;
}

function Directory(hub: Props) {
  const { networkId, models, fleetStatus } = hub;
  const bg = networkId === BG;
  const city = cityName(networkId);
  const { target, resume } = hub;
  const fleet = target?.kind === "models" || target?.kind === "model";
  const single = target?.kind === "model" || target?.kind === "line";
  const [mode, setMode] = useState(resume?.mode ?? "");
  const [query, setQuery] = useState(resume?.query ?? "");
  const [limit, setLimit] = useState(resume?.limit ?? batch);
  const more = useShowMore(limit, fleet ? ".hub-model .hub-share a" : ".hub-line summary", () => setLimit(limit + batch));
  const [expanded, setExpanded] = useState<Record<string,string>>(() => resume?.expanded ??
    (target?.kind === "line" ? { [target.routeId]:target.variantId || "" } : {}));
  const section = useRef<HTMLElement>(null);
  const [catalog, setCatalog] = useState<TransitCatalog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const cached = await offlineCatalog(networkId);
      if (cached) return cached;
      const response = await fetch(bg ? "/network/belgrade/stations.json" : "/network/stations.json", { signal:controller.signal });
      if (!response.ok) throw new Error();
      const catalog = validateCatalog(await response.json());
      if ((catalog.networkId || NS) !== networkId) throw new Error();
      return catalog;
    }
    void read().then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [networkId, bg, attempt]);

  const index = useMemo(() => catalog && indexCatalog(catalog), [catalog]);
  useLayoutEffect(() => {
    if (!resume || !index) return;
    const button = [...section.current?.querySelectorAll<HTMLButtonElement>("[data-hub-map]") ?? []]
      .find(b => b.dataset.hubMap === resume.focusLine);
    const frame = requestAnimationFrame(() => {
      if (!button) { section.current?.querySelector("h1")?.focus(); return; }
      window.scrollTo({top:resume.scrollTop, behavior:"instant"});
      button.focus({preventScroll:true});
      const rect = button.getBoundingClientRect();
      if (rect.top < 60 || rect.bottom > window.innerHeight - 70) button.scrollIntoView({block:"center"});
    });
    return () => cancelAnimationFrame(frame);
  }, [index, resume]);

  const terms = stationSearchText(query).split(" ").filter(Boolean);
  const matches = (value: string) => terms.every(term => value.includes(term));
  const scope = index?.rows.filter(({line}) => !mode || mode === (line.mode || "bus")) ?? [];
  const code = codeOf(query);
  const exact = code ? index?.rows.filter(row => row.code === code) : undefined;
  const prefix = code && /[0-9]/.test(code) ? scope.filter(row => row.code.startsWith(code)) : [];
  const lines = target?.kind === "line" ? scope.filter(row => row.line.id === target.routeId)
    : exact?.length ? exact.filter(({line}) => !mode || mode === (line.mode || "bus"))
    : prefix.length ? prefix : scope.filter(row => matches(row.text));
  const filteredModels = target?.kind === "model"
    ? models.filter(m => m.mode === target.mode && m.name === target.name && m.operatorId === target.operatorId)
    : models.filter(m => (!mode || mode === m.mode) &&
    matches(stationSearchText([m.name, m.operatorId, modeName(m.mode), sizeName(m.size), m.status].join(" "))));
  const shown = fleet ? filteredModels.length : lines.length;
  const selectable = fleet ? modes.filter(([id]) => id === mode || models.some(model => model.mode === id)) : modes;
  const loading = !fleet && !catalog;
  const reset = () => { setQuery(""); setLimit(batch); setMode(""); };

  return <section ref={section} className={`city-hub ${bg ? "hub-bg" : "hub-ns"}`}>
    <header className="hub-banner">
      <div>
        <nav className="hub-cities" aria-label="City guides">
          {[NS, BG].map(id => <a key={id} href={`#/cities/${id}`} aria-current={id === networkId ? "page" : undefined}
            onClick={e => {
              if (e.ctrlKey || e.shiftKey || e.metaKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              hub.onCity(id);
            }}>{cityName(id)}</a>)}
        </nav>
        <h1 tabIndex={-1}>{city}</h1>
        <p>{bg ? "Belgrade public transport" : "JGSP bus network"}</p>
      </div>
      <CityArt belgrade={bg}/>
    </header>
    {!hub.enabled && <p className="hub-advice">Browse freely. To log rides here, enable {city} in <a href="#/settings">Settings</a>.</p>}
    <div className="hub-view" role="group" aria-label="Browse">
      <button type="button" aria-pressed={!fleet} onClick={() => hub.onCity(networkId)}>Lines</button>
      <button type="button" aria-pressed={fleet} onClick={() => { window.location.hash = `#/cities/${networkId}/models`; }}>Vehicle models</button>
      <span>{fleet ? "By operator" : catalog && fmt.format(catalog.stations.length) + " stops"}</span>
    </div>
    {single ? <a className="hub-all" href={`#/cities/${networkId}${fleet ? "/models" : ""}`}>
      <Icon name="back"/>All {fleet ? "vehicle models" : "lines"}
    </a> : <div className="hub-filter">
      <label className="search-field"><Icon name="search"/><span className="sr-only">{fleet ? "Search vehicle models or operators" : "Search lines, destinations or stops"}</span>
        <input type="search" placeholder={fleet ? "Model or operator" : "Line, destination or stop"} value={query} onChange={e => { setQuery(e.target.value); setLimit(batch); }}/>
      </label>
      {bg && (selectable.length > 1 || mode) && <select aria-label="Transport mode" value={mode} onChange={e => { setMode(e.target.value); setLimit(batch); }}>
        <option value="">All modes</option>
        {selectable.map(([id,label]) => <option value={id} key={id}>{label}</option>)}
      </select>}
    </div>}
    {single && !loading && !shown && <p className="hub-note">This listing is unavailable in the current catalog.</p>}
    {fleet && <p className="hub-note">Add your own models while logging or in <a href="#/settings">Settings</a>. {models.length ? fleetStatus : ""}</p>}
    <div className="hub-results">
      <p role="status">{loading ? (failed ? "Lines unavailable" : "Loading lines…") :
        fleet && !models.length ? fleetStatus || "No model data available" :
          fmt.format(shown) + " " + (fleet ? "model listing" : bg ? "line" : "route variant") + (shown === 1 ? "" : "s")}</p>
      {(query || mode) && <button type="button" onClick={reset}>Clear filters</button>}
    </div>
    {loading && failed && <button className="button button-ghost" type="button" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Retry</button>}
    {!loading && !shown && (!!query || !!mode) && <p className="hub-note">Try a different search or clear your filters.</p>}
    {!fleet && index && lines.slice(0, limit).map(({ line }) =>
      <LineRow key={line.id} line={line} index={index} variant={expanded[line.id]}
        change={variant => setExpanded(current => {
          const next = {...current};
          if (variant === undefined) delete next[line.id];
          else next[line.id] = variant;
          return next;
        })}
        hub={{...hub, onMap:hub.onMap && ((city, number, selectedMode, variant) => {
          hub.onRemember?.({query, mode, limit, expanded, focusLine:line.id, scrollTop:window.scrollY});
          hub.onMap?.(city, number, selectedMode, variant);
        })}}/>)}
    {fleet && filteredModels.slice(0, limit).map((m,i) => <article className="hub-model" key={[m.name,m.mode,m.operatorId,i].join("/")}>
      <div>
        <h2>{m.name}</h2>
        <p>{[m.operatorId, modeName(m.mode), sizeName(m.size)].filter(Boolean).join(" · ")}</p>
        {m.status === "historical" && <small>Historical</small>}
      </div>
      <div className="hub-actions">
        <ModelSource model={m}/>
        <GuideLink kind="Model" hash={modelLink(networkId, m)} label={[m.name, m.operatorId].filter(Boolean).join(" · ")}/>
        {hub.enabled && hub.onLog && <button type="button" className="button button-ghost" aria-label={`Log ${m.name}`}
          onClick={() => hub.onLog?.({ networkId, mode:m.mode, busModel:m.name, busSize:m.size || undefined, operatorId:m.operatorId || undefined })}><Icon name="plus"/>Log ride</button>}
      </div>
    </article>)}
    {shown > limit && <button className="button button-ghost hub-more" type="button" onClick={more}>
      Show {Math.min(batch, shown - limit)} more
    </button>}
    <Sources bg={bg}/>
  </section>;
}

function LineRow(props: LineProps) {
  const {line, variant, change} = props;
  const open = variant !== undefined;
  return <details className="hub-line" open={open} onToggle={e => {
    if (e.currentTarget.open !== open) change(open ? undefined : line.variantIds[0]);
  }}>
    <summary>
      <span className="hub-number">{line.mode === "bg_voz" ? "BG Voz" : line.displayNumber}</span>
      <span className="hub-destination">{line.name}</span>
      {line.mode && line.mode !== "bg_voz" && <small>{modeName(line.mode)}</small>}
      <Icon name="chevron"/>
    </summary>
    {open && <LineDetails {...props}/>}
  </details>;
}

export default function CityHubs(props: Props) {
  return <Directory key={JSON.stringify([props.networkId,props.target])} {...props}/>;
}
