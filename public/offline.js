// Precache only the signed-out shell and static public files. APIs and user data never enter this cache.
const PREFIX = "buslogger-shell-";
const CACHE = PREFIX + new URL(self.location.href).searchParams.get("v");
const MAP = ["/network/fleet-belgrade.json", "/network/fleet-novi_sad.json", "/network/belgrade.html", "/network/belgrade/catalog.js", "/network/belgrade/stations.json", "/network/belgrade/lines.json", "/network/fleet.json", "/network/index.html", "/network/network.js", "/network/picker.js", "/network/network.css", "/network/catalog.js", "/network/stations.json"];
const ICONS = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-192.png", "/icon-maskable-512.png", "/apple-touch-icon.png", "/favicon.ico", "/favicon.svg"];
const LOGOS = ["gspns.jpg", "bmc.png", "feniksbus.png", "hess.png", "ikarbus.png", "irisbus.png", "mercedes.png", "neobus.png", "solaris.jpg", "volvo.png"].map((file) => "/logos/" + file);
const STATIC = [...MAP, ...ICONS, ...LOGOS];

async function install() {
  const shell = await fetch("/", { cache: "no-store", credentials: "omit", redirect: "error" });
  if (!shell.ok || !shell.headers.get("content-type")?.includes("text/html")) throw new Error("Cannot load the BusLogger shell");
  const html = await shell.clone().text();
  const chunks = new Set(Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g), (match) => match[1].replaceAll("&amp;", "&")));
  if (!chunks.size) throw new Error("No BusLogger build assets found");
  const cache = await caches.open(CACHE);
  // If any download fails, keep the previous worker active with its known-good shell.
  await cache.addAll([...chunks, ...STATIC].map((url) => new Request(url, { cache: "reload", credentials: "omit", redirect: "error" })));
  await cache.put("/", shell);
  await self.skipWaiting();
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("authorization")) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { signal: AbortSignal.timeout(5000) });
        if (response.status < 500) return response;
      } catch { /* A cached shell works without the server. */ }
      return await (await caches.open(CACHE)).match("/") ?? Response.error();
    })());
    return;
  }
  if (!url.pathname.startsWith("/_next/static/") && !STATIC.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url.pathname.startsWith("/_next/static/") ? request : url.pathname);
    return cached ?? fetch(request);
  })());
});
