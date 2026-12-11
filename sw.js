// Service worker: l'app deve aprirsi anche senza rete (al mercatino il segnale manca spesso).
// File del sito: rete con attesa breve, poi cache. Librerie esterne (Firebase, QR): cache prima.
// I dati non passano di qui: li gestisce Firestore con la sua cache locale.
const CACHE = "banchetto-v1";
const SHELL = [
  "./", "./index.html", "./css/app.css", "./js/app.js", "./js/store.js", "./js/firebase-config.js",
  "./manifest.webmanifest", "./icons/icona.svg", "./icons/apple-touch-icon.png",
];
const LIBRERIE = ["www.gstatic.com", "cdnjs.cloudflare.com"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (LIBRERIE.includes(url.hostname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(reteOCache(e.request));
});

async function reteOCache(req) {
  const cache = await caches.open(CACHE);
  const rete = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  // se la rete non risponde entro 2,5 secondi si usa la copia in cache (la rete intanto la aggiorna)
  const attesa = new Promise((r) => setTimeout(r, 2500));
  const vinto = await Promise.race([rete.catch(() => null), attesa]);
  if (vinto) return vinto;
  const hit = await cache.match(req, { ignoreSearch: true });
  return hit || rete;
}
