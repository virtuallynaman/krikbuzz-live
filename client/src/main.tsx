import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { follow, type Ball } from "./feed.ts";
import "./style.css";

function outcome(b: Ball) {
  if (b.wicket) return "Wicket";
  if (b.kind === "wide") return "Wide";
  if (b.kind === "noBall") return "No-ball · " + b.runs;
  return b.runs === 0 ? "Dot" : b.runs === 1 ? "1 run" : b.runs + " runs";
}
function MatchCentre() {
  const [status, setStatus] = useState("Connecting…");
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
      ),
    [],
  );
  const latest = feed[0];
  return (
    <main>
      <header>
        <span>
          Krikbuzz <em>Live</em>
        </span>
        <small role="status">{status}</small>
      </header>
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
          </section>
          <h2>Ball by ball</h2>
          <ol>
            {feed.map((b) => (
              <li key={b.seq}>
                <span>
                  {b.over - 1}.{b.ball}
                </span>
                <span>
                  {b.bowler} to {b.batter}
                  {b.freeHit ? " · Free hit" : ""}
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
