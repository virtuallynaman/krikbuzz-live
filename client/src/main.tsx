import { Account, useAccount } from "./account.tsx";
import { Predict, Leaderboard, Admin } from "./predictions.tsx";
import { request, message, match, type Board } from "./api.ts";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Ask, FanChat, useChat } from "./social.tsx";
import { follow, type Ball } from "./feed.ts";
import "./style.css";

function outcome(b: Ball) {
  if (b.wicket) return "Wicket";
  if (b.kind === "wide") return "Wide";
  if (b.kind === "noBall") return "No-ball · " + b.runs;
  return b.runs === 0 ? "Dot" : b.runs === 1 ? "1 run" : b.runs + " runs";
}
function MatchCentre() {
  const account = useAccount();
  const session = account.session;
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState("");
  function updateBoard(incoming: Board) {
    setBoard((old) =>
      !old || incoming.throughSeq >= old.throughSeq ? incoming : old,
    );
  }
  const [status, setStatus] = useState("Connecting…");
  const chat = useChat(status);
  const [feed, setFeed] = useState<Ball[]>([]);
  useEffect(
    () =>
      follow(
        location.origin,
        (ball) =>
          setFeed((old) =>
            old[0]?.gameId === ball.gameId
              ? [ball, ...old.slice(0, 11)]
              : [ball],
          ),
        setStatus,
        updateBoard,
        chat.receive,
      ),
    [chat.receive],
  );
  const latest = feed[0];
  useEffect(() => {
    if (status !== "Live") return;
    request<Board>(match + "/leaderboard")
      .then(updateBoard)
      .catch((e) => setError(message(e)));
  }, [status, latest?.gameId]);
  const visible = board?.gameId === latest?.gameId ? board : undefined;
  return (
    <main>
      <header>
        <span>
          Krikbuzz <em>Live</em>
        </span>
        <small role="status">{status}</small>
      </header>
      <Account account={account} />
      {latest ? (
        <>
          <section aria-label="Scoreboard">
            <small>DEMO · INNINGS {latest.innings} / 2</small>
            <h1>{latest.battingTeam}</h1>
            <div className="score">
              <strong>
                {latest.score.runs}/{latest.score.wickets}
              </strong>
              <span>
                {latest.score.overs} overs
                <br />
                Run rate {latest.score.runRate.toFixed(2)}
              </span>
            </div>
            {latest.target !== null && (
              <p>
                Target {latest.target}{" "}
                {latest.result &&
                  " · " +
                    {
                      chased: "Target reached",
                      tie: "Match tied",
                      defended: "Target defended",
                    }[latest.result]}
              </p>
            )}
            {latest.commentary && (
              <p className="latest" aria-live="polite">
                <b>{outcome(latest)}</b> · {latest.commentary}
              </p>
            )}
          </section>
          <div className="features">
            {session?.user.role === "admin" ? (
              <Admin token={session.token} />
            ) : (
              <Predict
                key={session?.user.id ?? "guest"}
                ball={latest}
                session={session}
                live={status === "Live"}
                throughSeq={visible?.throughSeq}
              />
            )}
            <Leaderboard
              board={visible}
              userId={session?.user.id}
              error={error}
            />
          </div>
          <div className="features">
            <Ask key={latest.gameId} />
            <FanChat
              chat={chat}
              live={status === "Live"}
              token={session?.token}
              key={session?.user.id ?? "guest"}
            />
          </div>
          <h2>Ball by ball</h2>
          <ol>
            {feed.map((b) => (
              <li key={b.seq}>
                <span>
                  {b.over - 1}.{b.ball}
                </span>
                <span>
                  {b.commentary ??
                    b.bowler +
                      " to " +
                      b.batter +
                      (b.freeHit ? " · Free hit" : "")}
                </span>
                <b>{outcome(b)}</b>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>Waiting for the first delivery…</p>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<MatchCentre />);
