import { expect, it } from "vitest";
import { advance, type Position } from "../server/src/cricket/demo.ts";
import {
  addBall,
  groupOvers,
  matchesFilter,
  marker,
  outcome,
  overSummary,
  predictionWindow,
  situation,
} from "../client/src/match.ts";
import { apply, startInnings } from "../server/src/cricket/score.ts";
import { gameLimit, type Ball } from "../client/src/feed.ts";

it("keeps the current game's complete deliveries and totals extras without consuming balls", () => {
  let state: Position | null = null;
  let feed: Ball[] = [];
  let gameStart = 1;
  let runs = 0;
  for (let seq = 1; seq <= 500; seq++) {
    const step = advance(state);
    state = step;
    const ball: Ball = {
      ...step.event,
      gameId: step.gameId,
      seq,
      matchId: "demo",
      type: "ball",
      recordedAt: 0,
    };
    if (!feed.length || feed[0].inningsEnded || feed[0].overComplete) runs = 0;
    runs += ball.runs;
    if (feed[0]?.gameId !== ball.gameId) gameStart = seq;
    feed = addBall(feed, ball);
    expect(feed.every((b) => b.gameId === ball.gameId)).toBe(true);
    expect(feed.length).toBe(seq - gameStart + 1);
    expect(feed.length).toBeLessThanOrEqual(gameLimit);
    const groups = groupOvers(feed);
    expect(groups.at(-1)?.runs).toBe(runs);
    if (ball.gameEnded) {
      expect(groups.flatMap((g) => g.balls)).toEqual([...feed].reverse());
      for (const innings of [1, 2]) {
        const side = groups.filter((g) => g.last.innings === innings);
        expect(side.map((g) => g.last.over)).toEqual(side.map((_, i) => i + 1));
        expect(side.reduce((sum, g) => sum + g.runs, 0)).toBe(
          side.at(-1)?.last.score.runs,
        );
      }
    }
    const over = overSummary(feed);
    expect(over.runs).toBe(runs);
    expect(over.pending).toBe(6 - ball.ball + Number(!ball.isLegal));
    expect(outcome(ball)).toBeTruthy();
    if (ball.target && !ball.gameEnded) {
      expect(situation(ball)).toContain(
        "need " + (ball.target - ball.score.runs) + " run",
      );
      expect(situation(ball)).toContain(
        "from " + (30 - ball.score.legalBalls) + " ball",
      );
    }
  }
});

it("shows the actual margin or tie when play stops", () => {
  const ball: Ball = {
    ...advance(null).event,
    gameId: 1,
    seq: 1,
    matchId: "demo",
    type: "ball",
    recordedAt: 0,
  };
  const target = ball.score.runs + 2;
  expect(situation({ ...ball, result: "defended", target })).toBe(
    "Mavericks won by 1 run",
  );
  expect(situation({ ...ball, result: "tie", target: target - 1 })).toBe(
    "Match tied",
  );
  expect(situation({ ...ball, result: "chased", target: target - 2 })).toBe(
    "Blazers won by 10 wickets",
  );
});

it("locks only the confirmed game, innings and over and advances on the first delivery", () => {
  const last = { gameId: 4, innings: 2, over: 3, inningsEnded: false };
  const pick = {
    gameId: 4,
    innings: 2,
    over: 4,
    bucket: "11+" as const,
    points: null,
    overRuns: null,
    voided: false,
  };
  const history = [
    { ...pick, gameId: 3, bucket: "0-5" as const },
    { ...pick, innings: 1 },
  ];
  expect(predictionWindow(last, history).current).toBeUndefined();
  const restored = [...history, pick];
  expect(predictionWindow(last, restored).current).toEqual(pick);
  expect(predictionWindow({ ...last, over: 4 }, restored)).toMatchObject({
    over: 5,
    current: undefined,
    previous: pick,
  });
});

it("keeps a confirmed opening pick across the change of innings or game until play starts", () => {
  const last = { gameId: 4, innings: 1, over: 5, inningsEnded: false };
  const pick = {
    gameId: 4,
    innings: 2,
    over: 1,
    bucket: "6-10" as const,
    points: null,
    overRuns: null,
    voided: false,
  };
  const next = { ...pick, gameId: 5, innings: 1, bucket: "0-5" as const };
  expect(predictionWindow(last, [pick]).current).toEqual(pick);
  const chase = { ...last, innings: 2 };
  expect(predictionWindow(chase, [pick, next]).current).toEqual(next);
  expect(
    predictionWindow({ ...chase, over: 3, inningsEnded: true }, [next]).current,
  ).toEqual(next);
  expect(
    predictionWindow({ ...last, gameId: 5, over: 1 }, [next]),
  ).toMatchObject({ over: 2, current: undefined, previous: next });
});

it("distinguishes penalties from additional bat runs in the strip and spoken score", () => {
  const wide = apply(startInnings(), { kind: "wide", batRuns: 0 }).event;
  expect([marker(wide), outcome(wide), wide.runs]).toEqual([
    "Wd",
    "Wide · 1 extra",
    1,
  ]);
  for (const batRuns of [0, 1, 2, 3, 4, 6] as const) {
    const { event } = apply(startInnings(), { kind: "noBall", batRuns });
    expect(marker(event)).toBe(batRuns ? "Nb+" + batRuns : "Nb");
    expect(event.score).toMatchObject({ runs: 1 + batRuns, legalBalls: 0 });
    if (batRuns === 1)
      expect(outcome(event)).toBe(
        "No-ball · 1 extra plus 1 run off the bat · 2 runs total",
      );
  }
  const winning = apply(startInnings(1), { kind: "noBall", batRuns: 4 }).event;
  expect([marker(winning), outcome(winning), winning.runs]).toEqual([
    "Nb",
    "No-ball · 1 extra",
    1,
  ]);
});

it("filters on bat runs and dismissal, even when an extra changes the total", () => {
  for (const kind of ["legal", "noBall"] as const) {
    for (const batRuns of [0, 1, 2, 3, 4, 6] as const) {
      const { event } = apply(startInnings(), { kind, batRuns });
      expect(matchesFilter(event, "All balls")).toBe(true);
      expect(matchesFilter(event, "Boundaries")).toBe(
        batRuns === 4 || batRuns === 6,
      );
      expect(matchesFilter(event, "Wickets")).toBe(false);
    }
  }
  for (const kind of ["wide", "bowled"] as const) {
    const { event } = apply(startInnings(), { kind, batRuns: 0 });
    expect(matchesFilter(event, "Wickets")).toBe(kind === "bowled");
    expect(matchesFilter(event, "Boundaries")).toBe(false);
  }
});
