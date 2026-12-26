// build-worker.mjs supplies shell and version. An incomplete install never replaces a working shell.
const prefix = "krikbuzz-shell-";
const current = prefix + version;
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(current);
      await cache.addAll(
        shell.map(
          (path) =>
            new Request(path, {
              cache: "reload",
              credentials: "omit",
              redirect: "error",
            }),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== current) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.headers.has("authorization")
  )
    return;
  const page =
    request.mode === "navigate" && ["/", "/index.html"].includes(url.pathname);
  if (!page && (url.search || !shell.includes(url.pathname))) return;
  event.respondWith(
    (async () => {
      // Always ask the origin for the newest HTML. Runtime responses never enter Cache Storage.
      if (page) {
        try {
          const response = await fetch(request, {
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          });
          if (response.ok) return response;
        } catch {}
      }
      return (
        (await caches.match(page ? "/index.html" : url.pathname, {
          cacheName: current,
        })) ?? fetch(request)
      );
    })(),
  );
});

self.addEventListener("push", (event) => {
  const { body, seq } = event.data.json();
  event.waitUntil(
    self.registration.showNotification("Wicket · Krikbuzz Live", {
      body,
      tag: "demo-wicket",
      data: { seq },
      icon: "/icon-192.png",
      renotify: false,
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const match = windows.find(
        (client) => new URL(client.url).pathname === "/",
      );
      if (match) return match.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
