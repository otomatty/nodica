// Never cache a workspace, attachment, API response, page URL or title.
// Currently open editors keep unpublished changes in separate local drafts.
const cacheName = "nodica-offline-v1"
const offlineAssets = ["/offline.html", "/offline.js", "/mark.svg"]
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(offlineAssets))
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Only remove this app's own offline caches, including earlier builds.
            .filter(
              (k) =>
                (k.startsWith("nodica-offline-") && k !== cacheName) ||
                /^cosense-offline-v[1-3]$/.test(k),
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})
self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return
  if (offlineAssets.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(url.pathname, { cacheName })))
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        // Static Assets may canonicalize /offline.html to /offline. Browsers
        // reject redirected cache responses for manual navigation requests.
        const fallback = await caches.match("/offline.html", { cacheName })
        return fallback ? new Response(fallback.body, { headers: fallback.headers }) : Response.error()
      }),
    )
  }
})
