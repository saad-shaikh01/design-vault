/* Client Studio service worker. It only makes the app installable and shows a friendly offline page.
   It never caches pages that contain lead data and never touches API requests: everything else goes to the network. */
const CACHE = "studio-shell-v1";
const OFFLINE = "/studio-offline.html";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/studio-icon-192.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  // only page navigations are handled; on a network failure show the offline page (no data inside)
  if (r.mode === "navigate") e.respondWith(fetch(r).catch(() => caches.match(OFFLINE)));
});
