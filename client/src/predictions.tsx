import { useEffect, useState } from "react";
import { match, message, request, type Prediction, type Board } from "./api.ts";
import type { Session } from "./account.tsx";
import type { Ball } from "./feed.ts";
import {
  nextOver,
  buckets,
  type Bucket,
} from "../../server/src/cricket/predictions.ts";

export function Admin({ token }: { token: string }) {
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
    <div className="panel">
      <button onClick={advance} disabled={busy}>
        Simulate one ball
      </button>{" "}
      <small role="status">{notice}</small>
    </div>
  );
}

export function Predict({
  ball,
  session,
  live,
  throughSeq,
}: {
  ball: Ball;
  session?: Session;
  live: boolean;
  throughSeq?: number;
}) {
  const { gameId, innings, over } = nextOver(ball);
  const [picks, setPicks] = useState<Prediction[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    let active = true;
    request<{ predictions: Prediction[] }>(match + "/predictions", token)
      .then(({ predictions }) => {
        if (active) setPicks(predictions);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [token, throughSeq, refresh, live]);
  const current = picks.find(
    (p) => p.gameId === gameId && p.innings === innings && p.over === over,
  );
  const previous = picks
    .filter((p) => p.gameId === ball.gameId && p !== current)
    .at(-1);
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
      setRefresh((r) => r + 1);
    }
  }
  return (
    <section className="panel">
      <small>
        {gameId !== ball.gameId ? "NEXT GAME · " : ""}INNINGS {innings} · OVER{" "}
        {over}
      </small>
      <h2>Predict the runs</h2>
      <div className="choices">
        {buckets.map((b) => (
          <button
            key={b}
            disabled={!live || busy || !!current || !token}
            aria-pressed={current?.bucket === b}
            onClick={() => choose(b)}
          >
            {b}
          </button>
        ))}
      </div>
      <p role="status">
        {!token
          ? "Sign in to predict."
          : current
            ? "Your pick is locked in."
            : !live
              ? "Waiting for live scores…"
              : "10 points for a hit, 3 for the adjacent bucket."}
      </p>
      {previous && (
        <small>
          Over {previous.over} · {previous.bucket} ·{" "}
          {previous.voided
            ? "Not played"
            : previous.points === null
              ? "In play"
              : previous.overRuns + " runs · +" + previous.points + " pts"}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function Leaderboard({
  board,
  userId,
  error,
}: {
  board?: Board;
  userId?: string;
  error: string;
}) {
  return (
    <section className="panel">
      <h2>Leaderboard</h2>
      {!board ? (
        <p>{error || "Loading scores…"}</p>
      ) : board.leaderboard.length === 0 ? (
        <p>No scored predictions this game.</p>
      ) : (
        <ol>
          {board.leaderboard.map((row, i) => (
            <li key={row.userId}>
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
