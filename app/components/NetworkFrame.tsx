"use client";

import { useLayoutEffect, useRef, useEffectEvent } from "react";
import { normalizeStationSelection } from "../lib/store";
import type { RideStationSelection } from "../lib/types";
import type { RidePrefill } from "./RideDialog";

type Props = { networkId: string; transportMode?: string } & ({ mode: "routes"; lineNumber?: string; preferredVariantId?:string; preview?:boolean; onLog: (prefill: RidePrefill) => void } | {
  mode: "picker";
  endpoint: "boarding" | "exit" | "sighting";
  lineNumber: string;
  value: RideStationSelection | null;
  boardingStation?: RideStationSelection | null;
  preferredVariantId?: string;
  onStation: (station: RideStationSelection) => void;
  onCancel: () => void;
  onUnavailable: () => void;
});

/** Each visible map has its own bridge, including when choosing a stop over the Routes page. */
export default function NetworkFrame(props: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const receiveAction = useEffectEvent((message: MessageEvent["data"]) => {
    if (props.mode === "routes") {
      if (message?.type === "log") props.onLog(message);
      return;
    }
    if (message?.type === "cancel") props.onCancel();
    if (message?.type === "station") {
      let station;
      try { station = normalizeStationSelection(message.station); }
      catch { props.onUnavailable(); return; }
      if (station) props.onStation(station);
    }
  });

  useLayoutEffect(() => {
    const node = frame.current!;
    let active = true;
    let locationRequest = 0;
    const send = (message: object) => {
      if (active) node.contentWindow?.postMessage(message, location.origin);
    };
    function locate() {
      const request = ++locationRequest;
      const reply = (point?: number[]) => {
        if (active && request === locationRequest) send({ type: "location", point });
      };
      if (!navigator.geolocation) return reply();
      try {
        navigator.geolocation.getCurrentPosition(({ coords }) => reply([coords.longitude, coords.latitude]),
          () => reply(), { timeout: 10000, maximumAge: 30000, enableHighAccuracy: props.mode === "picker" });
      } catch { reply(); }
    }
    function receive(event: MessageEvent) {
      if (!active || event.origin !== location.origin || !node.contentWindow || event.source !== node.contentWindow) return;
      const msg = event.data;
      if (msg?.type === "stopSelected" && props.mode === "routes") {
        // Reveal the iframe above the bottom navigation after the keyboard closes.
        node.scrollIntoView({block:"nearest"});
      } else if (msg?.type === "locate") locate();
      else receiveAction(msg);
    }
    window.addEventListener("message", receive);
    return () => {
      active = false;
      window.removeEventListener("message", receive);
    };
  }, [props.mode, props.networkId]);

  function loaded() {
    if (props.mode === "routes") {
      if (props.lineNumber || props.preview) frame.current?.contentWindow?.postMessage({
        type:"showLine", lineNumber:props.lineNumber, mode:props.transportMode,
        variant:props.preferredVariantId, preview:props.preview,
      },location.origin);
      return;
    }
    const node = frame.current;
    if (!node?.contentDocument?.querySelector("canvas") || !node.contentWindow ||
        !("stationPicker" in node.contentWindow) || !("receiveBusMap" in node.contentWindow)) return props.onUnavailable();
    node.contentWindow?.postMessage({
      type: "picker", transportMode:props.transportMode, lineNumber: props.lineNumber.trim(), endpoint: props.endpoint,
      boardingStation: props.endpoint === "exit" ? props.boardingStation : undefined,
      value: props.value ?? undefined, preferredVariantId: props.preferredVariantId,
    }, location.origin);
  }

  return <iframe ref={frame} src={props.networkId === "belgrade" ? "/network/belgrade.html" : "/network/index.html"} onLoad={loaded}
    title={props.mode === "picker" ? "Station map" : props.networkId === "belgrade" ? "Belgrade transport network" : "Novi Sad bus network"}
    className={props.mode === "picker" ? "station-map" : "route-frame"} />;
}
