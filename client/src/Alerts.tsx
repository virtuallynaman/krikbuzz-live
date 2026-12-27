import { useEffect, useState } from "react";
import { match, request } from "./api.ts";

const path = match + "/push";
function manage(action: string, subscription: PushSubscription) {
  return request<{ expires: string | null }>(path, undefined, {
    action,
    subscription,
  });
}
export function Alerts() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<{
    manager: PushManager;
    key: string;
  }>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(
    null,
  );
  const [expires, setExpires] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (
      !import.meta.env.PROD ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    )
      return;
    let active = true;
    async function load() {
      const { publicKey } = await request<{ publicKey: string | null }>(path);
      const { pushManager: manager } = await navigator.serviceWorker.ready;
      const sub = await manager.getSubscription();
      if (!active || (!publicKey && !sub)) return;
      setSettings({ manager, key: publicKey ?? "" });
      setSubscription(sub);
      if (sub) {
        const state = await manage("status", sub);
        if (active) setExpires(state.expires);
      }
    }
    function sync() {
      void load().catch(() => {
        if (active) setError("Couldn’t check alerts. Try again online.");
      });
    }
    sync();
    window.addEventListener("online", sync);
    return () => {
      active = false;
      window.removeEventListener("online", sync);
    };
  }, []);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(
      () => setExpires(null),
      Math.max(0, Date.parse(expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  if (!settings) return <span>Newest first</span>;
  const { manager, key } = settings;
  async function change(enable: boolean) {
    setBusy(true);
    setError("");
    try {
      if (enable) {
        const sub =
          subscription ??
          (await manager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        setSubscription(sub);
        setExpires((await manage("subscribe", sub)).expires);
      } else if (subscription) {
        await manage("unsubscribe", subscription);
        setExpires(null);
        await subscription.unsubscribe();
        setSubscription(null);
      }
    } catch {
      setError(
        Notification.permission === "denied"
          ? "Notifications blocked. Check site permissions."
          : "Couldn’t change alerts. Check your connection and browser settings.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="alerts">
      <button
        className="plain"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Wicket alerts{expires ? " · On" : ""}
      </button>
      {open && (
        <div className="alert-settings">
          <small>
            On this device for one hour, even in the background. At most one
            alert every 60 seconds.
          </small>
          <p role="status">
            {expires && "On until " + new Date(expires).toLocaleTimeString()}
          </p>
          {key && !expires && (
            <button
              disabled={busy}
              className="primary"
              onClick={() => change(true)}
            >
              Enable for 1 hour
            </button>
          )}
          {subscription && (
            <button disabled={busy} onClick={() => change(false)}>
              Unsubscribe
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
