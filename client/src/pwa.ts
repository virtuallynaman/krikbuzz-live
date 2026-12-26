import { useEffect, useState } from "react";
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

// An existing tab can finish a draft before it loads a newly activated release.
export function useReleaseUpdate() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    const workers = navigator.serviceWorker;
    let controlled = !!workers.controller;
    function changed() {
      if (controlled) setAvailable(true);
      controlled = !!workers.controller;
    }
    workers.addEventListener("controllerchange", changed);
    return () => workers.removeEventListener("controllerchange", changed);
  }, []);
  return available;
}
