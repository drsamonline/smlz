/* sw.js — the app shell, cached so the page opens with the network off.
 *
 * The app already makes no request after it loads; this is the other half of the
 * same promise: once it has been opened, it opens again with no network at all.
 *
 * Only same-origin GETs are touched. Nothing is intercepted, logged or forwarded.
 */
const CACHE = "smlz-v1";
const SHELL = [
  "./",
  "index.html",
  "theme.css",
  "styles.css",
  "archive.js",
  "lib.js",
  "strings.js",
  "app.js",
  "vendor/export-kit.js",
  "favicon.svg",
  "manifest.webmanifest"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(hit => {
      if (hit) return hit;
      return fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match("index.html"));
    })
  );
});
