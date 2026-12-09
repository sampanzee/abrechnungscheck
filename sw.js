// Offline-Speicher: Beim Installieren werden alle App-Dateien und die Bibliotheken (PDF-Leser, Texterkennung)
// auf dem Gerät abgelegt. Danach braucht die App kein Internet mehr, außer um nach Updates zu sehen.
const VERSION = "abrcheck-1.14.0";
const RUNTIME = "abrcheck-runtime";
const SHELL = ["./", "index.html", "style.css", "lohnsteuer.js", "netto.js", "logic.js", "abrocr.js", "ocr.js", "app.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "deu.traineddata",
  "fonts/IBMPlexMono-Regular.woff", "fonts/IBMPlexMono-Bold.woff"];
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
  "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js",
  "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-lstm.wasm.js"
];
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\//;

// Bibliotheken holen, die noch fehlen. Schlägt einzeln fehl, ohne die Installation abzubrechen; beim nächsten Start wird nachgeholt.
async function warmLibs() {
  const c = await caches.open(RUNTIME);
  await Promise.all(LIBS.map(async u => {
    if (await c.match(u)) return;
    try { const res = await fetch(u, { mode: "cors", cache: "reload" }); if (res.ok) await c.put(u, res); } catch (e) {}
  }));
}
async function libStatus() { const c = await caches.open(RUNTIME); const have = await Promise.all(LIBS.map(u => c.match(u))); return have.filter(Boolean).length + "/" + LIBS.length; }

self.addEventListener("install", e => {
  // App-Dateien immer frisch vom Server, nicht aus dem Browser-Zwischenspeicher
  // Nur die eigenen Dateien abwarten (iOS lässt für die Installation wenig Zeit); Bibliotheken kommen danach per "warm"
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== RUNTIME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", e => {
  if (e.data === "skipWaiting") self.skipWaiting();
  if (e.data === "warm") e.waitUntil(warmLibs().then(libStatus).then(st => e.source && e.source.postMessage({ libs: st })));
});

// Nicht länger als 15 Sekunden auf das Netz warten
const net = req => Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error("Zeitüberschreitung")), 15000))]);

self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // eigene Dateien: aus dem Speicher; Seitenaufrufe landen immer bei index.html
    const key = req.mode === "navigate" ? "index.html" : req;
    e.respondWith(caches.open(VERSION).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit || net(req)));
  } else if (CDN.test(req.url)) {
    e.respondWith(caches.open(RUNTIME).then(c => c.match(req.url).then(hit => hit || net(req).then(res => { if (res.ok || res.type === "opaque") c.put(req.url, res.clone()); return res; }))));
  }
});
