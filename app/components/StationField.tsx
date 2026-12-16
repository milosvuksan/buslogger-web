"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RideStationSelection } from "../lib/types";
import { bundledCatalog, closestStations, offlineCatalog, refreshCatalog, stationDirections, exitAfter, stationChoices, stationLabel, type TransitCatalog } from "../lib/transit";
import NetworkFrame from "./NetworkFrame";
import { useShowMore } from "./ui";

type Props = {
  networkId: string; transportMode:string;
  endpoint: "boarding" | "exit" | "sighting";
  lineNumber: string;
  suggestClosest?: boolean;
  preferredVariantId?: string;
  boardingStation?: RideStationSelection | null;
  value: RideStationSelection | null;
  onChange: (value: RideStationSelection | null) => void;
};

const labels = { boarding: "Boarded at", exit: "Exited at", sighting: "Seen at" };
const titles = { boarding: "Boarding station", exit: "Exit station", sighting: "Sighting station" };

export default function StationField(props: Props) {
  const { endpoint, value, onChange } = props;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const label = labels[endpoint];
  return <fieldset className="station-field wide" data-endpoint={endpoint}>
    <legend>{label} (optional)</legend>
    {value && <p className="station-summary">{stationLabel(value)}{value.sequence != null && <small>Route stop {value.sequence + 1}</small>}</p>}
    {props.suggestClosest && !value && <ClosestStations networkId={props.networkId} mode={props.transportMode}
      line={props.lineNumber} onChoose={selection => { onChange(selection); toggleRef.current?.focus(); }} />}
    <div className="button-row">
      <button ref={toggleRef} type="button" className="text-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {value ? "Replace station" : "Choose station"}
      </button>
      {value && <button type="button" className="text-button" onClick={() => { onChange(null); toggleRef.current?.focus(); }}>Clear {titles[endpoint].toLowerCase()}</button>}
    </div>
    {open && <StationChooser {...props} onClose={() => setOpen(false)} />}
  </fieldset>;
}

function ClosestStations({ networkId, mode, line, onChoose }: {
  networkId: string; mode: string; line: string; onChoose: (station: RideStationSelection) => void;
}) {
  const [point, setPoint] = useState<[number, number] | null>();
  const [loaded, setLoaded] = useState<{ networkId: string; catalog: TransitCatalog | null }>();
  useEffect(() => {
    let active = true;
    const unavailable = () => { if (active) setPoint(null); };
    // One foreground fix per picker. Refilter locally on every line or mode change.
    const timer = setTimeout(() => {
      try {
        navigator.geolocation.getCurrentPosition(({ coords }) => {
          if (active) setPoint([coords.longitude, coords.latitude]);
        }, unavailable, { timeout: 10000, maximumAge: 0, enableHighAccuracy: true });
      } catch { unavailable(); }
    }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    let active = true;
    void bundledCatalog(networkId).catch(() => null).then(catalog => {
      if (active) setLoaded({ networkId, catalog });
    });
    return () => { active = false; };
  }, [networkId]);
  const catalog = loaded?.networkId === networkId ? loaded.catalog : undefined;
  const choices = useMemo(() => point && catalog ? closestStations(catalog, mode, line, point) : [],
    [point, catalog, mode, line]);
  const status = point === null ? "Location unavailable. Choose a station manually."
    : catalog === null ? "Station suggestions unavailable."
    : !point || !catalog ? "Finding the closest stations on this device…"
    : choices.length ? "Closest stations" + (line.trim() ? " · " + line.trim() : "")
    : "No matching stations. Check the line or choose a station manually.";
  return <>
    <p className="station-note" role="status">{status}</p>
    {choices.length > 0 && <div className="closest-stations">
      {choices.map(({ selection, meters, lines }) => <button type="button" key={selection.stationId} onClick={() => onChoose(selection)}>
        <span>{stationLabel(selection)}<small>{lines.slice(0, 5).join(" · ")}{lines.length > 5 && " +" + (lines.length - 5)}</small></span>
        <b className="mono">{meters < 1000 ? Math.round(meters) + " m" : (meters / 1000).toFixed(1) + " km"}</b>
      </button>)}
    </div>}
  </>;
}

function StationChooser({ networkId, transportMode, endpoint, lineNumber, preferredVariantId, boardingStation, value, onChange, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [view, setView] = useState<"map" | "list" | "unavailable">("map");
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const choose = (station: RideStationSelection) => { onChange(station); onClose(); };

  return <dialog className="station-chooser" ref={dialog} aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header>
      <h2 id={title}>{titles[endpoint]}</h2>
      <div className="station-views">
        <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>Map</button>
        <button type="button" aria-pressed={view !== "map"} onClick={() => setView("list")}>List</button>
      </div>
      <button type="button" className="text-button" onClick={onClose}>Cancel</button>
    </header>
    {view === "map" ? <NetworkFrame networkId={networkId} transportMode={transportMode} mode="picker" endpoint={endpoint} lineNumber={lineNumber} value={value}
      preferredVariantId={preferredVariantId} boardingStation={boardingStation} onStation={choose} onCancel={onClose} onUnavailable={() => setView("unavailable")} />
      : <StationList networkId={networkId} lineNumber={lineNumber} transportMode={transportMode} savedVariant={value?.routeVariantId} preferredVariant={preferredVariantId} boardingStation={boardingStation} unavailable={view === "unavailable"} onChoose={choose} />}
  </dialog>;
}

function StationList({ networkId, lineNumber, transportMode, savedVariant, preferredVariant, boardingStation, unavailable, onChoose }: {
  lineNumber: string;
  transportMode: string;
  networkId: string;
  savedVariant?: string | null;
  preferredVariant?: string;
  boardingStation?: RideStationSelection | null;
  unavailable: boolean;
  onChoose: (station: RideStationSelection) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<TransitCatalog | null>(null);
  const [query, setQuery] = useState("");
  const [variant, setVariant] = useState<string>();
  const [status, setStatus] = useState("Loading stations…");
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(40);
  const more = useShowMore(limit, ".station-results button", () => setLimit(limit + 40));
  useEffect(() => {
    searchRef.current?.focus();
    let active = true;
    async function load() {
      let cached = await offlineCatalog(networkId);
      if (!cached) {
        try {
          cached = await bundledCatalog(networkId);
        } catch { /* The server may still supply a current catalog. */ }
      }
      if (!active) return;
      if (cached) setCatalog(cached);
      try {
        const fresh = await refreshCatalog(networkId);
        if (active) { setCatalog(fresh); setStatus(""); }
      } catch {
        if (active) setStatus(cached ? "Using offline stations." : "Stations unavailable. You can still save your entry.");
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt, networkId]);

  const directions = useMemo(() => catalog && stationDirections(catalog, transportMode, lineNumber),
    [catalog, transportMode, lineNumber]);
  const options = directions?.options ?? [];
  const preferred = options.find(o => o.id === (savedVariant ?? preferredVariant) && (!lineNumber.trim() || o.matches));
  const selected = options.find(o => o.id === (variant ?? preferred?.id));
  const activeVariant = selected?.id ?? "";
  const byLine = !!lineNumber.trim() && (variant === "line" || (variant === undefined && !selected));
  const after = catalog && selected && (selected.matches || !lineNumber.trim())
    ? exitAfter(catalog, activeVariant, boardingStation) : null;
  const choices = useMemo(() => {
    if (!catalog || !directions) return [];
    const matches = stationChoices(catalog, query, activeVariant, directions.labels, after);
    return byLine ? matches.filter(({station}) => directions.labels.has(station.id)) : matches;
  }, [catalog, query, activeVariant, directions, after, byLine]);
  return <div className="station-picker">
    {unavailable && <p role="status">The map could not load. Choose a station from the list.</p>}
    <label>Search name or code<input ref={searchRef} value={query}
      onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
      onChange={(e) => { setQuery(e.target.value); setLimit(40); }} /></label>
    <label>Route<select value={byLine ? "line" : activeVariant} onChange={(e) => { setVariant(e.target.value); setLimit(40); }}>
      {lineNumber.trim() && <option value="line">On line {lineNumber.trim()}</option>}
      <option value="">All stations</option>
      {options.map(({id, label}) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <p className="station-note">{networkId === "belgrade" ? "Choose a direction to see the stop order. Some stops are approximate." : "Platform matches and route order are unverified. Choose a route to see individual stops."}</p>
    {after != null && <p className="station-note">Stops after {boardingStation?.nameSnapshot} appear first.</p>}
    {status && <p role="status" className="station-note">{status} <button type="button" className="text-button"
      onClick={() => { setStatus("Loading stations…"); setAttempt(attempt + 1); }}>Refresh stations</button></p>}
    <span className="sr-only" role="status">{Math.min(choices.length, limit)} of {choices.length} matching stops</span>
    <div className="station-results">
      {choices.slice(0, limit).map(({ station: s, selection }) =>
        <button type="button" key={`${s.id}:${selection.sequence}`} onClick={() => onChoose(selection)}>
          <strong>{s.name}</strong>
          {!activeVariant && directions?.labels.has(s.id) && <small>{Array.from(directions.labels.get(s.id)!).join(" / ")}</small>}
          <small>{[selection.sequence != null ? `Stop ${selection.sequence + 1}` : null, s.cityName, s.stopCode && "Code " + s.stopCode,
            s.platformLabel, s.identityPrecision === "scraper_name_collapsed" ? "Shared stop name" :
              s.identityPrecision === "approximate_point" ? "Approximate location" : null].filter(Boolean).join(" · ")}</small>
        </button>)}
      {catalog && !choices.length && <p>No matching stations. Try All stations.</p>}
    </div>
    {choices.length > limit && <button type="button" className="text-button" onClick={more}>Show more ({choices.length - limit} remaining)</button>}
  </div>;
}
