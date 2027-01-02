const CACHE_NAME = /*__CACHE_NAME__*/ "addhole-v6"
const PRECACHE_ASSETS = /*__PRECACHE_ASSETS__*/ []
const MAX_RUNTIME_ENTRIES = 120
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon-16.png",
  "/icon-32.png",
  "/icon-192.png",
  "/icon-512.png",
  ...PRECACHE_ASSETS,
]
const APP_SHELL_SET = new Set(APP_SHELL)

async function trimRuntimeCache() {
  const cache = await caches.open(CACHE_NAME)
  const keys = await cache.keys()
  const runtimeKeys = keys.filter((req) => {
    const pathname = new URL(req.url).pathname
    return !APP_SHELL_SET.has(pathname)
  })
  const overflow = runtimeKeys.length - MAX_RUNTIME_ENTRIES
  if (overflow <= 0) return
  for (let i = 0; i < overflow; i++) {
    await cache.delete(runtimeKeys[i])
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  )
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  )
  self.clients.claim()
})

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith("/u/")) return
  if (
    url.pathname.startsWith("/start") ||
    url.pathname.startsWith("/en/start") ||
    url.pathname.startsWith("/pl/start")
  ) {
    return
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone()
            const key = url.pathname || "/"
            caches.open(CACHE_NAME).then((cache) => cache.put(key, copy))
          }
          return response
        })
        .catch(() =>
          caches
            .match(url.pathname || "/")
            .then((cached) => cached || caches.match("/"))
        )
    )
    return
  }

  if (url.pathname === "/manifest.webmanifest" || url.pathname === "/sw.js") {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    )
    return
  }

  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ||
        fetch(event.request).then((response) => {
          if (!response || response.status !== 200 || response.type === "opaque") {
            return response
          }
          const copy = response.clone()
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, copy))
            .then(() => trimRuntimeCache())
            .catch(() => {})
          return response
        })
    )
  )
})
