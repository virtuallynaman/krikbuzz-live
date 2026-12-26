import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, message, request, type User } from "./api.ts";
import { Icon } from "./icon.tsx";

export type Session = { user: User; token: string };
type Mode = "login" | "signup";
const storageKey = "krikbuzz.token";

function savedToken() {
  try {
    return sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function useAccount() {
  const [session, setSession] = useState<Session>();
  const [loading, setLoading] = useState(() => !!savedToken());
  const [restoreError, setRestoreError] = useState("");
  const [mode, setMode] = useState<Mode>();
  const dialog = useRef<HTMLDialogElement>(null);
  function open(next: Mode = "login") {
    if (!loading) setMode(next);
  }
  useEffect(() => {
    if (!mode) return;
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
    modal?.querySelector("input")?.focus();
  }, [mode]);
  function change(value?: Session) {
    try {
      if (value) sessionStorage.setItem(storageKey, value.token);
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* Storage blocked. Keep the current session in memory only. */
    }
    setRestoreError("");
    setSession(value);
  }
  useEffect(() => {
    if (!loading) return;
    const token = savedToken();
    if (!token) {
      setLoading(false);
      return;
    }
    request<{ user: User }>("/api/auth/me", token)
      .then(({ user }) => change({ user, token }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) {
          change();
          setRestoreError("Session expired. Please log in again.");
        } else setRestoreError("Couldn’t restore your account.");
      })
      .finally(() => setLoading(false));
  }, [loading]);
  return {
    session,
    loading,
    restoreError,
    retry: () => setLoading(true),
    change,
    mode,
    dismiss: () => setMode(undefined),
    dialog,
    open,
  };
}

export function Account({
  account,
  offline,
}: {
  account: ReturnType<typeof useAccount>;
  offline: boolean;
}) {
  const { loading, session, change, open, mode, dialog, restoreError } =
    account;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || offline || !mode) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await request<Session>(
        "/api/auth/" + mode,
        undefined,
        Object.fromEntries(form),
      );
      dialog.current?.close();
      change(result);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const login = mode === "login";
  return (
    <>
      <div className="account">
        {loading ? (
          <span role="status">Restoring session…</span>
        ) : session ? (
          <>
            <span className="identity" title={session.user.name}>
              {session.user.name}
              <span className="role"> · {session.user.role}</span>
            </span>
            <button className="plain" onClick={() => change()}>
              Sign out
            </button>
          </>
        ) : (
          <>
            <button className="plain" onClick={() => open()}>
              Log in
            </button>
            <button className="join" onClick={() => open("signup")}>
              Sign up
            </button>
          </>
        )}
      </div>
      {restoreError && !loading && (
        <div className="restore" role="alert">
          {restoreError}
          {sessionStorage.getItem(storageKey) && (
            <button
              className="plain"
              disabled={offline}
              onClick={account.retry}
            >
              Retry
            </button>
          )}
        </div>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="access-title"
        onClose={() => {
          setError("");
          account.dismiss();
        }}
      >
        <div className="heading">
          <h2 id="access-title">{login ? "Log in" : "Join Krikbuzz Live"}</h2>
          <button
            aria-label="Close"
            className="plain"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <form onSubmit={submit} key={mode}>
          {!login && (
            <label>
              Display name
              <input
                autoComplete="nickname"
                name="name"
                maxLength={60}
                required
              />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete={login ? "current-password" : "new-password"}
              required
            />
          </label>
          {!login && (
            <small>
              Use at least 8 characters. Your name is public in chat and on the
              leaderboard.
            </small>
          )}
          {offline ? (
            <p role="status">You’re offline. Reconnect to continue.</p>
          ) : (
            error && <p role="alert">{error}</p>
          )}
          <button className="primary" disabled={busy || offline}>
            {busy ? "Please wait…" : login ? "Continue" : "Create account"}
          </button>
          <button
            className="plain"
            type="button"
            disabled={busy}
            onClick={() => {
              setError("");
              open(login ? "signup" : "login");
            }}
          >
            {login ? "Create a fan account" : "Already registered? Log in"}
          </button>
        </form>
      </dialog>
    </>
  );
}
