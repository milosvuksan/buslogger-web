"use client";

import { useEffect, useState } from "react";
import noviSad from "../../public/network/fleet-novi_sad.json";
import belgrade from "../../public/network/fleet-belgrade.json";
import { cachedFleet, refreshFleet, type FleetCatalog } from "./fleet-catalog";

function initial(city:string) {
  const bundled = city === "belgrade" ? belgrade : noviSad;
  const cached = cachedFleet(city);
  return {catalog: (cached || bundled) as FleetCatalog, status: cached ? "Saved fleet catalog" : "Bundled fleet catalog"};
}

export function useFleet(city:string) {
  const [current,setCurrent] = useState(() => initial(city));
  const [attempt,setAttempt] = useState(0);
  const retry = () => setAttempt(v => v+1);
  useEffect(() => {
    const controller = new AbortController();
    // Some mobile browsers support AbortController but lack AbortSignal.any.
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    refreshFleet(city,controller.signal).then(catalog => {
      if (!controller.signal.aborted) setCurrent({catalog,status:"Updated from server"});
    }).catch(() => { if (!controller.signal.aborted) setCurrent(initial(city)); })
      .finally(() => window.clearTimeout(timeout));
    const retry = () => setAttempt(v => v+1);
    window.addEventListener("online",retry);
    return () => { window.clearTimeout(timeout); controller.abort(); window.removeEventListener("online",retry); };
  }, [city,attempt]);
  // Never expose suggestions from the previous city while the request runs.
  return { ...(current.catalog.networkId === city ? current : initial(city)), retry };
}
