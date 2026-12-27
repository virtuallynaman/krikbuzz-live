// Serve as /sw.js only when reverting to a release without a service worker.
// Existing tabs can finish a draft. Reloading online picks up the old HTML.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("krikbuzz-shell-"))
          .map((key) => caches.delete(key)),
      );
      await self.registration.unregister();
    })(),
  );
});
