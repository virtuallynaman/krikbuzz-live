import type { Prediction } from "./api.ts";
import { nextOver } from "../../server/src/cricket/predictions.ts";
import type { Ball } from "./feed.ts";
import { oversPerInnings, teams } from "../../server/src/cricket/score.ts";

export { teams, oversPerInnings };
export function addBall(previous: Ball[], ball: Ball) {
  return previous[0]?.gameId === ball.gameId && previous[0].seq === ball.seq - 1
    ? [ball, ...previous.slice(0, 11)]
    : [ball];
}

function count(n: number, word: string) {
  return n + " " + word + (n === 1 ? "" : "s");
}

export function situation(ball: Ball) {
  const { score, target, result } = ball;
  const remaining = oversPerInnings * 6 - score.legalBalls;
  if (result === "tie") return "Match tied";
  if (result === "chased")
    return "Blazers won by " + count(10 - score.wickets, "wicket");
  if (target !== null) {
    const needed = target - score.runs;
    if (result === "defended")
      return "Mavericks won by " + count(needed - 1, "run");
    return (
      "Blazers need " +
      count(needed, "run") +
      " from " +
      count(remaining, "ball")
    );
  }
  if (ball.inningsEnded)
    return "Blazers need " + count(score.runs + 1, "run") + " to win";
  return "Mavericks batting · " + count(remaining, "ball") + " left";
}

type Result = Pick<Ball, "kind" | "wicket" | "batRuns" | "runs" | "extras">;

export function marker(b: Result) {
  if (b.wicket) return "W";
  if (b.kind === "wide") return "Wd";
  if (b.kind === "noBall") return b.batRuns ? "Nb+" + b.batRuns : "Nb";
  return String(b.runs);
}

export function outcome(b: Result) {
  if (b.wicket) return "Wicket";
  if (b.kind !== "wide" && b.kind !== "noBall")
    return b.runs === 0 ? "Dot ball" : count(b.runs, "run");
  const penalty =
    (b.kind === "wide" ? "Wide" : "No-ball") + " · " + count(b.extras, "extra");
  if (!b.batRuns) return penalty;
  return (
    penalty +
    " plus " +
    count(b.batRuns, "run") +
    " off the bat · " +
    count(b.runs, "run") +
    " total"
  );
}

export function overSummary(feed: Ball[]) {
  const latest = feed[0];
  const balls = feed
    .filter((b) => b.innings === latest.innings && b.over === latest.over)
    .reverse();
  const legal = balls.filter((b) => b.isLegal).length;
  const bowled = latest.score.legalBalls - (latest.over - 1) * 6;
  // A long over can exceed the replay window. Never present a partial total.
  const complete =
    legal === bowled &&
    (balls.length < feed.length ||
      feed.length < 12 ||
      latest.seq === balls.length);
  return {
    balls,
    pending: 6 - bowled,
    runs: complete ? balls.reduce((sum, b) => sum + b.runs, 0) : null,
  };
}

// A prediction is immutable. Only a confirmed pick for the open window locks the controls.
export function predictionWindow(
  ball: Pick<Ball, "gameId" | "innings" | "over" | "inningsEnded">,
  picks: Prediction[],
) {
  const target = nextOver(ball);
  const current = picks.find(
    (p) =>
      p.gameId === target.gameId &&
      p.innings === target.innings &&
      p.over === target.over,
  );
  const previous = picks.findLast(
    (p) => p.gameId === ball.gameId && p !== current,
  );
  return { ...target, current, previous };
}
