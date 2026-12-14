// Network first, so a new version shows at once; the cache only lets the page open offline.
// Reports come from another origin and are never cached here.
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(fetch(event.request, { cache: "no-cache" }).then(response => {
    const copy = response.clone();
    if (response.ok) caches.open("mizu-owner").then(cache => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request)));
});
