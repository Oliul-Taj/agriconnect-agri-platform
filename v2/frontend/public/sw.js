// App shell: network first with cache fallback. Hashed assets: cache first. API calls are never cached here.
const CACHE = "agriconnect-v2-shell-1";
// Hashed file names are read from the page itself, so the very first visit already works offline.
async function precache() {
  const cache = await caches.open(CACHE);
  const html = await (await fetch("/", { cache: "no-store" })).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll(["/", "/manifest.webmanifest", "/icon.svg", ...assets]);
}
self.addEventListener("install", (e) => { e.waitUntil(precache()); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api")) return;
  const font = /fonts\.(googleapis|gstatic)\.com/.test(url.host);
  if (url.origin !== location.origin && !font) return;
  const keep = (res) => { if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; };
  if (font || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/data/")) {
    e.respondWith(caches.match(e.request, { ignoreVary: true }).then((hit) => hit || fetch(e.request).then(keep)));
  } else {
    e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreVary: true }).then((hit) => hit || caches.match("/"))));
  }
});
