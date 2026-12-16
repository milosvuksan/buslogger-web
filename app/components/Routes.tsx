"use client";

import type { RidePrefill } from "./RideDialog";
import NetworkFrame from "./NetworkFrame";
import { cityName } from "../lib/identity";
import { ScreenHeader } from "./ui";
import "./routes.css";

export default function Routes({ networkId, onLog, line, variant, transportMode, preview }: { networkId:string; line?:string; variant?:string; transportMode?:string; preview?:boolean; onLog: (prefill: RidePrefill) => void }) {
  return <>
    <ScreenHeader title="Routes" subtitle={cityName(networkId) + " · Explore lines and stations offline."} />
    <nav className="hub-links" aria-label="Explore the network">
      <a href={`#/cities/${networkId}`}>{cityName(networkId)} lines and vehicles</a>
      {networkId === "belgrade" && <a href="https://www.bgprevoz.rs/linije/aktuelne-izmene" referrerPolicy="no-referrer">Belgrade service changes</a>}
      {preview && <a href="#/settings">Enable logging in Settings</a>}
    </nav>
    <NetworkFrame key={[networkId,line,variant,transportMode].join(":")} lineNumber={line} transportMode={transportMode} preferredVariantId={variant} preview={preview} networkId={networkId} mode="routes" onLog={onLog} />
  </>;
}
