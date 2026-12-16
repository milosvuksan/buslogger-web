"use client";

import { useEffect, useMemo, useState } from "react";
import { BG, NS } from "../lib/identity";
import type { JournalEntry } from "../lib/types";
import { Icon } from "./ui";

// Same compact tuples used by the offline Routes renderer.
type Point = [number, number];
type Line = [string,string,string,string,Point[],[string,Point|null][],string[],string?,string?,string?];
type Network = {stations:[string,string,Point][];lines:Line[]};
const cached = new Map<string,Promise<Network>>();

function network(city:string) {
  const existing = cached.get(city);
  if (existing) return existing;
  const response = fetch(city===BG ? "/network/belgrade/catalog.js" : "/network/catalog.js")
    .then(async result => {
      if (!result.ok) throw Error("Map unavailable");
      // Only the static data is used here. Never inject or execute a script in the journal.
      const json = (await result.text()).replace(/^window\.busNetwork=/,"").replace(/;\s*$/,"");
      return JSON.parse(json) as Network;
    }).catch(error => { cached.delete(city); throw error; });
  cached.set(city,response);
  return response;
}

function diagram(data:Network, entry:JournalEntry) {
  const line = entry.lineNumber.toUpperCase().trim();
  const stop = entry.boardingStation;
  const service = data.lines.filter(r => (r[8] || "bus") === (entry.mode || "bus"));
  const exact = service.filter(r => r[1].toUpperCase() === line);
  const options = (exact.length ? exact : service.filter(r => r[6]?.includes(line)))
    .filter(r => !stop || r[5].some(v => v[0] === stop.stationId));
  const route = options.find(r => r[0] === stop?.routeVariantId)
    || options.find(r => r[2] === entry.lineTitle) || (options.length === 1 ? options[0] : null);
  if (!route || route[4].length<2) return null;
  const points = new Map(data.stations.map(s => [s[0],s[2]]));
  const visits = route[5].map(([id,p]) => p || points.get(id)).filter((p):p is Point => !!p);
  if (visits.length < 2) return null;
  const xs = route[4].map(p => p[0]), ys = route[4].map(p => p[1]);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.max(...ys), bottom = Math.min(...ys);
  const centerX = (left+right)/2, centerY = (top+bottom)/2;
  const scale = Math.min(450 / ((right-left)*.707), 190 / (top-bottom));
  if (!Number.isFinite(scale)) return null;
  const project = ([x,y]:Point):Point => [Math.round(300+(x-centerX)*scale*.707), Math.round(125-(y-centerY)*scale)];
  const trace = "M" + route[4].map(project).join(" ");
  // Show surrounding transit corridors as context. Clip out distant route geometry.
  const backdrop:string[] = [];
  for (const other of data.lines) {
    if (other === route || other[7] === "1") continue;
    let path = "", active = false, lastX = 0, lastY = 0;
    for (const p of other[4]) {
      const [x,y] = project(p);
      if (x < -30 || x > 630 || y < -30 || y > 290) { active = false; continue; }
      if (active && Math.abs(x-lastX)+Math.abs(y-lastY) < 5) continue;
      path += (active ? " " : "M") + x + "," + y;
      active = true; lastX=x; lastY=y;
    }
    if (path.length>20) backdrop.push(path);
    if (backdrop.length>=36) break;
  }
  const labels = route[2].split(/ → | - | – /);
  return {trace, backdrop:backdrop.join(""), stops:visits.map(project), labels};
}

type Diagram = NonNullable<ReturnType<typeof diagram>>;
function Endpoints({ map }: {map:Diagram}) {
  const first = map.stops[0], last = map.stops[map.stops.length-1];
  return <>{[first,last].map(([x,y],i) => {
    const label = i ? map.labels.at(-1) : map.labels[0];
    if (!label || label.length > 26 || map.labels.length < 2) return null;
    const upper = i ? last[1]<first[1] : first[1]<=last[1];
    const tx = Math.min(585,Math.max(15,x+(x<300 ? 16 : -16)));
    return <text key={i} x={tx} y={Math.min(242,Math.max(23,y+(upper?-10:22)))} textAnchor={x<300?"start":"end"}>
      {label === label.toUpperCase() ? label[0]+label.slice(1).toLowerCase() : label}
    </text>;
  })}</>;
}

export default function RidePreview({entry, onExit}: {entry:JournalEntry; onExit:()=>void}) {
  const city = entry.networkId || NS;
  const [loaded,setLoaded] = useState<{city:string;data:Network}>();
  useEffect(() => {
    let active = true;
    void network(city).then(data => { if (active) setLoaded({city,data}); }).catch(() => {});
    return () => { active=false; };
  },[city]);
  const map = useMemo(() => loaded?.city===city && diagram(loaded.data,entry), [loaded,city,entry]);
  if (!map) return null;
  return <button type="button" className="dash-map" aria-label={"Choose exit stop for "+entry.lineNumber} onClick={onExit}>
    <svg viewBox="0 0 600 260" aria-hidden="true">
      <path d={map.backdrop} className="dash-tracks"/>
      <path d={map.trace} className="dash-casing"/>
      <path d={map.trace} className="dash-trace"/>
      {map.stops.map(([x,y],i) => <circle key={i} cx={x} cy={y} r={i===0 || i===map.stops.length-1 ? 8 : 3.6}/>)}
      <Endpoints map={map}/>
    </svg>
    <span><Icon name="pin" size={15}/> Choose exit <Icon name="right" size={14}/></span>
  </button>;
}
