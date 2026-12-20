const CACHE_NAME = "akademik-kutuphane-v48-personal-clip-notes";
const APP_FILES = ["/", "/index.html", "/styles.css", "/app.js", "/pdf-text.js", "/library.html", "/library.js", "/manifest.webmanifest", "/favicon.svg", "/clips.html", "/clips.js", "/navigation.js", "/original.html", "/original.js", "/books.html", "/books.js", "/reader.html", "/reader.js", "/reading.html", "/reading.css", "/reading.js", "/quotes.html", "/quotes.js", "/admin.html", "/admin.js", "/register.html", "/register.js", "/reset-password.html", "/reset-password.js"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request, {cache:"no-store"});
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});