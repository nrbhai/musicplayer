const CACHE_NAME = "bharat-player-v56";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./deck-light.css",
  "./manifest.webmanifest",
  "./icon.svg",
  "./js/lrc-parser.js",
  "./js/metadata-parser.js",
  "./js/flac-decoder.js",
  "./js/audio-dsp.js",
  "./js/storage.js",
  "./js/demo-tracks.js",
  "./js/visualizer.js",
  "./js/app.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).catch(() => {
        if (event.request.mode === "navigate") {
          return caches.match("./index.html");
        }
        return undefined;
      });
    })
  );
});
