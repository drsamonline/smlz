/* sw.js — the app shell, cached so the page opens with the network off.
 *
 * The app already makes no request after it loads; this is the other half of the
 * same promise: once it has been opened, it opens again with no network at all.
 *
 * Only same-origin GETs are touched. Nothing is intercepted, logged or forwarded.
 */
/* The cache name carries the version, and tools/check_release.py fails when
   it drifts from VERSION. A cache name that never changes pins the app at
   whatever it cached first, because this worker serves cache-first. */
const CACHE = "smlz-1.19.0";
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

  const isPage = request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("index.html");

  event.respondWith(
    /* A page is fetched first, so a deploy is seen on the next visit; a stylesheet
       or script is served from the cache first, so a slow network never costs the
       reader a broken layout. Both fall back to the cache, which is the point. */
    (isPage
      ? fetch(request).then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        }).catch(() => caches.match(request).then(hit => hit || caches.match("index.html")))
      : caches.match(request).then(hit => hit || fetch(request).then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        }))
    ).catch(() => caches.match("index.html"))
  );
});
