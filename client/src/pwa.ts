export function registerWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .then((registration) => {
      function update() {
        if (!document.hidden && navigator.onLine)
          void registration.update().catch(() => {});
      }
      window.addEventListener("online", update);
      setInterval(update, 3600000);
    })
    .catch(() => {
      /* The online application also works without offline storage. */
    });
}
