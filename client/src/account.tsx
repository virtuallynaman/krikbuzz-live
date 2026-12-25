import { useEffect, useState, type FormEvent } from "react";
import { message, request, type User } from "./api.ts";

export type Session = { user: User; token: string };
const storageKey = "krikbuzz.token";

export function useAccount() {
  const [session, setSession] = useState<Session>();
  const [loading, setLoading] = useState(!!sessionStorage.getItem(storageKey));
  function change(value?: Session) {
    if (value) sessionStorage.setItem(storageKey, value.token);
    else sessionStorage.removeItem(storageKey);
    setSession(value);
  }
  useEffect(() => {
    const token = sessionStorage.getItem(storageKey);
    if (!token) return;
    request<{ user: User }>("/api/auth/me", token)
      .then(({ user }) => change({ user, token }))
      .catch(() => change())
      .finally(() => setLoading(false));
  }, []);
  return { session, loading, change };
}

export function Account({
  account,
}: {
  account: ReturnType<typeof useAccount>;
}) {
  const { loading, session, change } = account;
  const [mode, setMode] = useState<"signup" | "login" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await request<Session>(
        "/api/auth/" + mode,
        undefined,
        Object.fromEntries(form),
      );
      change(result);
      setMode(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <p role="status">Restoring session…</p>;
  if (session)
    return (
      <div className="account">
        <span>
          {session.user.name} · {session.user.role}
        </span>
        <button onClick={() => change()}>Sign out</button>
      </div>
    );
  return (
    <div className="access">
      <div className="account">
        <span>Join chat and predictions</span>
        <div className="actions">
          {(["login", "signup"] as const).map((m) => (
            <button
              key={m}
              disabled={busy}
              aria-pressed={mode === m}
              onClick={() => {
                setError("");
                setMode(mode === m ? null : m);
              }}
            >
              {m === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>
      </div>
      {mode && (
        <form onSubmit={submit} key={mode}>
          {mode === "signup" && (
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
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              required
            />
          </label>
          {mode === "signup" && (
            <small>
              Use at least 8 characters. Your name is public in chat and on the
              leaderboard.
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : mode === "login"
                ? "Continue"
                : "Create account"}
          </button>
        </form>
      )}
    </div>
  );
}
