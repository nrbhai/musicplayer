const CACHE_NAME = "soundaris-v104";
// App shell + bundled fonts, cached on install so the app (and every theme) works offline.
const ASSETS = [
  "./",
  "./index.html",
  "./privacy.html",
  "./disclaimer.html",
  "./legal.css",
  "./styles.css",
  "./manifest.webmanifest",
  "./tricolour-wave.svg",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/logo-96.png",
  "./icons/icon-maskable-512.png",
  "./js/lrc-parser.js",
  "./js/metadata-parser.js",
  "./js/flac-decoder.js",
  "./js/audio-dsp.js",
  "./js/storage.js",
  "./js/radio.js",
  "./js/visualizer.js",
  "./js/app.js",
  "./js/layout.js",
  "./fonts/fonts.css",
  "./fonts/baloo-2-devanagari-normal-500-800-e02363.woff2",
  "./fonts/baloo-2-latin-ext-normal-500-800-503e7e.woff2",
  "./fonts/baloo-2-latin-normal-500-800-f5fe33.woff2",
  "./fonts/figtree-latin-ext-normal-400-800-467cc9.woff2",
  "./fonts/figtree-latin-normal-400-800-3c512d.woff2",
  "./fonts/fraunces-latin-ext-normal-500-800-843e59.woff2",
  "./fonts/fraunces-latin-normal-500-800-8f90dc.woff2",
  "./fonts/fredoka-latin-ext-normal-400-700-18bbd1.woff2",
  "./fonts/fredoka-latin-normal-400-700-a4a694.woff2",
  "./fonts/ibm-plex-mono-latin-ext-normal-400-3e9c5a.woff2",
  "./fonts/ibm-plex-mono-latin-ext-normal-500-876101.woff2",
  "./fonts/ibm-plex-mono-latin-ext-normal-600-62a561.woff2",
  "./fonts/ibm-plex-mono-latin-ext-normal-700-4c1d8f.woff2",
  "./fonts/ibm-plex-mono-latin-normal-400-9c2bd7.woff2",
  "./fonts/ibm-plex-mono-latin-normal-500-e5509a.woff2",
  "./fonts/ibm-plex-mono-latin-normal-600-1cd0c0.woff2",
  "./fonts/ibm-plex-mono-latin-normal-700-4f3c75.woff2",
  "./fonts/ibm-plex-sans-latin-ext-normal-400-632855.woff2",
  "./fonts/ibm-plex-sans-latin-normal-400-868a23.woff2",
  "./fonts/jetbrains-mono-latin-ext-normal-400-700-c8b23d.woff2",
  "./fonts/jetbrains-mono-latin-normal-400-700-0a7197.woff2",
  "./fonts/manrope-latin-ext-normal-400-800-59b5f9.woff2",
  "./fonts/manrope-latin-normal-400-800-58ee19.woff2",
  "./fonts/mukta-devanagari-normal-400-e259ee.woff2",
  "./fonts/mukta-devanagari-normal-500-6a97da.woff2",
  "./fonts/mukta-devanagari-normal-600-28598f.woff2",
  "./fonts/mukta-devanagari-normal-700-7669f2.woff2",
  "./fonts/mukta-devanagari-normal-800-556e90.woff2",
  "./fonts/mukta-latin-ext-normal-400-468f31.woff2",
  "./fonts/mukta-latin-ext-normal-500-c50356.woff2",
  "./fonts/mukta-latin-ext-normal-600-0cb134.woff2",
  "./fonts/mukta-latin-ext-normal-700-f6c2de.woff2",
  "./fonts/mukta-latin-ext-normal-800-fbc01f.woff2",
  "./fonts/mukta-latin-normal-400-d43d6e.woff2",
  "./fonts/mukta-latin-normal-500-8795ca.woff2",
  "./fonts/mukta-latin-normal-600-6aa6e2.woff2",
  "./fonts/mukta-latin-normal-700-34cd39.woff2",
  "./fonts/mukta-latin-normal-800-b5d0db.woff2",
  "./fonts/nunito-latin-ext-normal-400-800-9abf3b.woff2",
  "./fonts/nunito-latin-normal-400-800-ff573f.woff2",
  "./fonts/sora-latin-ext-normal-400-800-ab8405.woff2",
  "./fonts/sora-latin-normal-400-800-46cba0.woff2",
  "./fonts/space-grotesk-latin-ext-normal-400-700-c0b223.woff2",
  "./fonts/space-grotesk-latin-normal-400-700-4ecc7e.woff2",
  "./fonts/space-mono-latin-ext-normal-400-1fb609.woff2",
  "./fonts/space-mono-latin-ext-normal-700-9ebd82.woff2",
  "./fonts/space-mono-latin-normal-400-b354aa.woff2",
  "./fonts/space-mono-latin-normal-700-e3882d.woff2",
];

// Some hosts redirect /index.html to / and /privacy.html to /privacy (Cloudflare Pages does). A cached
// redirect can't be used to open a page offline, so keep the final page under the original address.
async function storable(response) {
  if (!response.redirected) return response;
  const body = await response.blob();
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

self.addEventListener("install", (event) => {
  // One file at a time, so a single failure can't cancel the whole offline install.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map(async (asset) => {
          try {
            const response = await fetch(asset, { cache: "no-cache" });
            if (response.ok) await cache.put(asset, await storable(response));
          } catch (_err) {
            // Offline or missing: this file is cached later, the first time it loads.
          }
        })
      )
    )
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

// Network first, so an updated app shows its new version straight away; the cache is the
// offline fallback. API calls and audio streams are never cached.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.status === 200 && response.type === "basic") {
          const copy = response.clone();
          caches
            .open(CACHE_NAME)
            .then(async (cache) => cache.put(event.request, await storable(copy)))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode !== "navigate") return Response.error();
        // Hosts that drop ".html" from addresses (/privacy for /privacy.html): browsers remember that
        // redirect, so look the page up under its .html name too.
        if (url.pathname !== "/" && !/\.[a-z0-9]+$/i.test(url.pathname)) {
          const page = await caches.match(url.pathname + ".html");
          if (page) return page;
        }
        return caches.match("./index.html");
      })
  );
});
