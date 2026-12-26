import { useEffect, useState } from "react";
import { match, message, request, type Prediction, type Board } from "./api.ts";
import type { Session } from "./account.tsx";
import type { Ball } from "./feed.ts";
import { Icon } from "./icon.tsx";
import { predictionWindow } from "./match.ts";
import { buckets, type Bucket } from "../../server/src/cricket/predictions.ts";

export function Admin({ token, live }: { token: string; live: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function advance() {
    setBusy(true);
    try {
      const { ball } = await request<{ ball: Ball }>(
        match + "/simulate",
        token,
        {},
      );
      setNotice("Added delivery " + ball.seq);
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Admin controls</h2>
      <button className="primary" onClick={advance} disabled={busy || !live}>
        Simulate one ball
      </button>
      <p role="status">{busy ? "Adding delivery…" : notice}</p>
    </section>
  );
}

export function Predict({
  ball,
  session,
  live,
  throughSeq,
  login,
}: {
  ball: Ball;
  session?: Session;
  live: boolean;
  throughSeq?: number;
  login: () => void;
}) {
  const [picks, setPicks] = useState<Prediction[]>([]);
  const { gameId, innings, over, current, previous } = predictionWindow(
    ball,
    picks,
  );
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(!!session);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    // Recheck after reconnect or submission. Routine leaderboard refreshes
    // update points in the background without disabling a new over's choices.
    if (!live || busy) {
      setLoading(true);
      return;
    }
    let active = true;
    request<{ predictions: Prediction[] }>(match + "/predictions", token)
      .then(({ predictions }) => {
        if (active) {
          setPicks(predictions);
          setLoadError("");
        }
      })
      .catch((e) => {
        if (active) setLoadError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, throughSeq, refresh, live, busy]);
  useEffect(() => {
    setError("");
  }, [gameId, innings, over]);
  async function choose(bucket: Bucket) {
    if (!token || busy || current) return;
    setBusy(true);
    setError("");
    try {
      const { prediction } = await request<{ prediction: Prediction }>(
        match + "/predictions",
        token,
        { innings, over, bucket },
        gameId,
      );
      setPicks((old) => [...old, prediction]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel prediction">
      <h2>
        <Icon name="predict" />
        Predict the runs
      </h2>
      <p className="next">
        {gameId !== ball.gameId ? "Next game · " : ""}Innings {innings} · Over{" "}
        {over}
      </p>
      <div
        className="choices"
        role="group"
        aria-label={"Runs in innings " + innings + ", over " + over}
      >
        {buckets.map((b) => (
          <button
            key={b}
            disabled={
              !live || busy || loading || !!current || !token || !!loadError
            }
            aria-pressed={current?.bucket === b}
            onClick={() => choose(b)}
          >
            {current?.bucket === b && <Icon name="check" />}
            {b}
          </button>
        ))}
      </div>
      <p role="status" aria-atomic="true">
        {current ? (
          <>
            Your pick is locked in · <strong>{current.bucket} runs</strong>
          </>
        ) : !live ? (
          "Waiting for live scores…"
        ) : busy ? (
          "Saving prediction…"
        ) : loading ? (
          "Checking your picks…"
        ) : loadError ? null : !token ? (
          <>
            <button className="link" onClick={login}>
              Log in
            </button>{" "}
            to predict and earn points.
          </>
        ) : (
          "Pick once before the over starts."
        )}
      </p>
      <small>10 pts for a hit · 3 pts for the adjacent range</small>
      {previous && (
        <p className="pick" role="status">
          Innings {previous.innings} · Over {previous.over} · {previous.bucket}{" "}
          ·{" "}
          {previous.voided
            ? "Not played"
            : previous.points === null
              ? "In play"
              : previous.overRuns + " runs · +" + previous.points + " pts"}
        </p>
      )}
      {error && !current && <p role="alert">{error}</p>}
      {loadError && (
        <p role="alert">
          {loadError}{" "}
          <button
            className="link"
            disabled={!live}
            onClick={() => {
              setLoadError("");
              setLoading(true);
              setRefresh((n) => n + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
    </section>
  );
}
export function Leaderboard({
  board,
  userId,
  error,
  retry,
  live,
}: {
  board?: Board;
  userId?: string;
  error: string;
  retry: () => void;
  live: boolean;
}) {
  return (
    <section className="panel">
      <div className="heading">
        <h2>Leaderboard</h2>
        <span>This game</span>
      </div>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="link" disabled={!live} onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {!board ? (
        !error && (
          <p role="status">
            {live ? "Loading scores…" : "Waiting for live scores…"}
          </p>
        )
      ) : board.leaderboard.length === 0 ? (
        <p className="empty">
          No scores yet. Rankings appear when a predicted over ends.
        </p>
      ) : (
        <ol className="rankings" aria-label="Fan rankings">
          {board.leaderboard.map((row, i) => (
            <li
              key={row.userId}
              className={row.userId === userId ? "mine" : ""}
            >
              <span>{i + 1}</span>
              <span>
                {row.name}
                {row.userId === userId ? " (you)" : ""}
              </span>
              <b>{row.points} pts</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
