import { expect, it } from "vitest";
import { advance, type Position } from "../server/src/cricket/demo.ts";
import {
  addBall,
  outcome,
  overSummary,
  situation,
} from "../client/src/match.ts";
import type { Ball } from "../client/src/feed.ts";

it("keeps the current game's recent deliveries and totals extras without consuming balls", () => {
  let state: Position | null = null;
  let feed: Ball[] = [];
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
    feed = addBall(feed, ball);
    expect(feed.every((b) => b.gameId === ball.gameId)).toBe(true);
    expect(feed.length).toBeLessThanOrEqual(12);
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
