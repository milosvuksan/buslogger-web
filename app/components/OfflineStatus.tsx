"use client";

import { useEffect, useState } from "react";

async function installOfflineShell() {
  // Next changes its chunk names on rebuild. Each release gets its own complete cache.
  const assets = Array.from(document.querySelectorAll("script[src],link[rel='stylesheet']"))
    .map((el) => el.getAttribute("src") ?? el.getAttribute("href"))
    .filter((url) => url?.startsWith("/_next/static/")).sort().join("\n");
  if (!assets) return;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(assets + process.env.NEXT_PUBLIC_NETWORK_REVISION));
  const version = Array.from(new Uint8Array(hash).slice(0, 12), (n) => n.toString(16).padStart(2, "0")).join("");
  await navigator.serviceWorker.register("/offline.js?v=" + version, { updateViaCache: "none" });
}

export default function OfflineStatus() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => {
      setOffline(!navigator.onLine);
      if (process.env.NODE_ENV === "production" && navigator.onLine && "serviceWorker" in navigator) {
        void installOfflineShell().catch(() => { /* Journal storage still works without Cache Storage. */ });
      }
    };
    update();
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);
  return offline ? <p className="offline-status" role="status">Offline · You can keep logging. Sync will resume when connected.</p> : null;
}
