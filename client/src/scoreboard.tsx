import { useState } from "react";
import { Alerts } from "./Alerts.tsx";
import type { Ball } from "./feed.ts";
import {
  filters,
  type Filter,
  matchesFilter,
  groupOvers,
  teams,
  oversPerInnings,
  outcome,
  marker,
  overSummary,
  situation,
} from "./match.ts";

function Marker({ ball }: { ball: Ball }) {
  const label = marker(ball);
  const tone = ball.wicket
    ? "wicket"
    : !ball.isLegal
      ? ball.batRuns
        ? "extra combined"
        : "extra"
      : ball.runs === 6
        ? "six"
        : ball.runs === 4
          ? "four"
          : "";
  return (
    <span className={"marker " + tone}>
      <span aria-hidden="true">{label}</span>
      <span className="sr">{outcome(ball)}</span>
    </span>
  );
}

function Over({ feed }: { feed: Ball[] }) {
  const { balls, pending, runs } = overSummary(feed);
  return (
    <div className="over">
      <span>This over</span>
      <div className="deliveries">
        {balls.map((b) => (
          <Marker key={b.seq} ball={b} />
        ))}
        {!feed[0].inningsEnded &&
          Array.from({ length: pending }, (_, i) => (
            <span key={"pending" + i} className="pending" aria-hidden="true" />
          ))}
      </div>
      {runs !== null && (
        <strong>
          {runs} {runs === 1 ? "run" : "runs"}
        </strong>
      )}
    </div>
  );
}

export function Scoreboard({ feed, status }: { feed: Ball[]; status: string }) {
  const ball = feed[0];
  const chasing = ball?.innings === 2;
  const batting = chasing ? 1 : 0;
  const remaining = ball && oversPerInnings * 6 - ball.score.legalBalls;
  const live = status === "Live";
  return (
    <section className="scoreboard" aria-label="Scoreboard">
      <h1 className="sr">
        {teams[0].name} versus {teams[1].name}
      </h1>
      <div className="ground">
        <div className="fixture">
          <span className={live ? "live" : "connection"} role="status">
            {status}
          </span>
          <span>{oversPerInnings}-over demo</span>
          {ball && <span>{chasing ? "2nd" : "1st"} innings</span>}
        </div>
        {ball ? (
          <>
            <div className="matchup">
              {[batting, 1 - batting].map((i) => (
                <div key={i} className="team">
                  <img
                    width="88"
                    height="88"
                    alt=""
                    src={i === 0 ? "/mavericks.svg" : "/blazers.svg"}
                  />
                  <div className="team-name">{teams[i].name}</div>
                  {i === batting ? (
                    <div className="score">
                      <strong aria-hidden="true">
                        {ball.score.runs}/{ball.score.wickets}
                      </strong>
                      <span aria-hidden="true">{ball.score.overs} ov</span>
                      <span className="sr">
                        {ball.score.runs} runs for {ball.score.wickets} wickets
                        after {ball.score.overs} overs
                      </span>
                    </div>
                  ) : ball.target !== null ? (
                    <div className="score previous">
                      <strong>{ball.target - 1}</strong>
                      <span>runs</span>
                    </div>
                  ) : (
                    <div className="waiting">Yet to bat</div>
                  )}
                </div>
              ))}
              <span className="vs" aria-hidden="true">
                vs
              </span>
            </div>
            <p className="situation">{situation(ball)}</p>
            <div className="rates">
              {ball.target !== null && (
                <span>
                  Target <b>{ball.target}</b>
                </span>
              )}
              <span>
                Run rate <b>{ball.score.runRate.toFixed(2)}</b>
              </span>
              {ball.target !== null && !ball.gameEnded && remaining > 0 && (
                <span>
                  Required<span className="sr"> run rate</span>{" "}
                  <b>
                    {(
                      ((ball.target - ball.score.runs) * 6) /
                      remaining
                    ).toFixed(2)}
                  </b>
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="loading" role="status">
            <strong>Mumbai vs Bengaluru</strong>
            {status === "Offline"
              ? "Connect to the internet to load scores."
              : status === "Reconnecting…"
                ? "Unable to load scores. Retrying automatically…"
                : status === "Waiting"
                  ? "Waiting for the first delivery…"
                  : "Loading match…"}
          </div>
        )}
      </div>
      {ball && <Over feed={feed} />}
      {ball && !live && (
        <div className="warning" role="status">
          {status === "Offline" ? "Offline · retrying." : "Reconnecting…"} Last
          updated{" "}
          <time dateTime={new Date(ball.recordedAt).toISOString()}>
            {new Date(ball.recordedAt).toLocaleString()}
          </time>
          . Missed balls will update automatically.
        </div>
      )}
    </section>
  );
}

export function Commentary({ feed }: { feed: Ball[] }) {
  return (
    <section className="panel commentary" aria-label="Commentary">
      <div className="heading">
        <h2>Ball by ball</h2>
        <Alerts />
      </div>
      <span className="sr" aria-live="polite" aria-atomic="true">
        {outcome(feed[0])}. {feed[0].score.runs} for {feed[0].score.wickets}.
      </span>
      <GameFeed key={feed[0].gameId} feed={feed} />
    </section>
  );
}

function inningsLabel(ball: Ball) {
  return (
    (ball.innings === 1 ? "First" : "Second") + " innings · " + ball.battingTeam
  );
}

function Breakdown({ overs }: { overs: ReturnType<typeof groupOvers> }) {
  return (
    <details className="breakdown">
      <summary>Over by over</summary>
      {overs.map(({ balls, last, runs }, i) => (
        <div key={balls[0].seq}>
          {overs[i - 1]?.last.innings !== last.innings && (
            <h3>{inningsLabel(last)}</h3>
          )}
          <div className="over-row">
            <span>Over {last.over}</span>
            <div className="deliveries">
              {balls.map((ball) => (
                <Marker key={ball.seq} ball={ball} />
              ))}
            </div>
            <b>
              {runs} {runs === 1 ? "run" : "runs"}
            </b>
          </div>
        </div>
      ))}
    </details>
  );
}

const recent = 12;

function GameFeed({ feed }: { feed: Ball[] }) {
  const [filter, setFilter] = useState<Filter>("All balls");
  const [expanded, setExpanded] = useState(false);
  const overs = groupOvers(feed);
  const matches = feed.filter((ball) => matchesFilter(ball, filter));
  const visible = expanded ? matches : matches.slice(0, recent);
  return (
    <>
      <div className="feed-tools">
        <select
          aria-label="Filter commentary"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value as Filter);
            setExpanded(false);
          }}
        >
          {filters.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <Breakdown overs={overs} />
      </div>
      {!matches.length && (
        <p role="status" className="empty">
          No {filter.toLowerCase()} yet this game.
        </p>
      )}
      <ol aria-label="Commentary, newest first" id="commentary-list">
        {visible.map((b, i) => {
          const previous = visible[i - 1];
          const newInnings = previous?.innings !== b.innings;
          // A filter can hide the sixth ball. Use the actual end-of-over score.
          const end =
            newInnings || previous.over !== b.over
              ? overs.find(
                  ({ last }) =>
                    last.innings === b.innings && last.over === b.over,
                )?.last
              : undefined;
          return (
            <li key={b.seq}>
              {newInnings && <div className="divider">{inningsLabel(b)}</div>}
              {end?.overComplete && (
                <div className="divider over-line">
                  <b>End of over {b.over}</b>
                  <span>
                    {end.score.runs}/{end.score.wickets}
                  </span>
                </div>
              )}
              <div className="delivery">
                <span className="number">
                  {b.over - 1}.{b.ball}
                </span>
                <Marker ball={b} />
                <div className="copy">
                  <b>
                    {b.bowler} to {b.batter}
                  </b>
                  <p>
                    {b.commentary ??
                      outcome(b) + (b.freeHit ? " · Free hit" : "")}
                  </p>
                </div>
                <span className="total">
                  {b.score.runs}/{b.score.wickets}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {matches.length > recent && (
        <button
          className="history"
          aria-controls="commentary-list"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? "Show recent only"
            : "Show older commentary (" + (matches.length - recent) + ")"}
        </button>
      )}
    </>
  );
}
