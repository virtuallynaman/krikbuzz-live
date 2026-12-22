import { it, expect } from "vitest";
import {
  apply,
  score,
  startInnings,
  finished,
  type Delivery,
} from "../server/src/cricket/score.ts";
import { advance, type Position } from "../server/src/cricket/demo.ts";

const wide = { kind: "wide", batRuns: 0 } as const;
const bowled = { kind: "bowled", batRuns: 0 } as const;
function legal(batRuns: Delivery["batRuns"]): Delivery {
  return { kind: "legal", batRuns };
}
it("uses legal balls for overs and run rate", () => {
  expect(score(startInnings()).runRate).toBe(0);
  expect(score({ ...startInnings(), runs: 47, legalBalls: 28 })).toMatchObject({
    overs: "4.4",
    runRate: 10.07,
  });
});
it.each([0, 1, 2, 3, 4, 6] as const)(
  "rotates strike for %i bat runs",
  (runs) => {
    const s = Object.freeze(startInnings());
    const { next, event } = apply(s, legal(runs));
    expect(next.striker).toBe(runs % 2);
    expect(event).toMatchObject({
      runs,
      batRuns: runs,
      extras: 0,
      isLegal: true,
    });
    expect(apply({ ...s, legalBalls: 5 }, legal(runs)).next.striker).toBe(
      1 - (runs % 2),
    );
  },
);
it("keeps a free hit across wides and no-balls without counting either as legal", () => {
  const initial = { ...startInnings(), legalBalls: 5 };
  const a = apply(initial, { kind: "noBall", batRuns: 1 });
  expect(a.event).toMatchObject({
    runs: 2,
    extras: 1,
    ball: 6,
    overComplete: false,
  });
  expect(a.next).toMatchObject({ striker: 1, freeHit: true });
  const b = apply(a.next, wide);
  expect(b.next).toMatchObject({
    runs: 3,
    striker: 1,
    legalBalls: 5,
    freeHit: true,
  });
  expect(() => apply(b.next, bowled)).toThrow();
  const c = apply(b.next, { kind: "noBall", batRuns: 4 });
  expect(c.event.runs).toEqual(5);
  const d = apply(c.next, legal(1));
  expect(d.event).toMatchObject({
    ball: 6,
    freeHit: true,
    overComplete: true,
    score: { overs: "1.0", runs: 9 },
  });
  expect(d.next).toMatchObject({ freeHit: false, striker: 1 });
  expect(apply(d.next, bowled).event).toMatchObject({ over: 2, ball: 1 });
});
it("brings in the next batter at a wicket and changes ends on the sixth", () => {
  const { next } = apply({ ...startInnings(), legalBalls: 5 }, bowled);
  expect(next).toMatchObject({ striker: 1, nonStriker: 2, wickets: 1 });
  let s = startInnings();
  for (let i = 0; i < 10; i++) s = apply(s, bowled).next;
  expect(finished(s)).toBe(true);
  expect(() => apply(s, wide)).toThrow();
});
it("ends a chase on extras or the full winning boundary", () => {
  for (const d of [wide, { kind: "noBall", batRuns: 6 } as const]) {
    const { event } = apply(startInnings(1), d);
    expect(event).toMatchObject({
      gameEnded: true,
      batRuns: 0,
      runs: 1,
      result: "chased",
      score: { legalBalls: 0 },
    });
  }
  expect(apply(startInnings(2), legal(6)).event).toMatchObject({
    result: "chased",
    runs: 6,
  });
});
it("distinguishes ties and successful defences", () => {
  const s = { ...startInnings(6), legalBalls: 29, runs: 4 };
  expect(apply(s, legal(1)).event.result).toBe("tie");
  expect(apply(s, legal(0)).event.result).toBe("defended");
});
it("reproduces the rotation across game boundaries and JSON restarts", () => {
  let p: Position | null = null;
  const totals = [0, 0];
  const first = [];
  for (let i = 0; i < 1000; i++) {
    const step = advance(p);
    expect(step).toEqual(advance(JSON.parse(JSON.stringify(p))));
    const { event, gameId, state } = step;
    if (gameId === 1) first.push(event);
    if (gameId === 9) {
      expect(event).toEqual(first.shift());
      if (event.gameEnded) {
        expect(first).toHaveLength(0);
        return;
      }
    }
    totals[event.innings - 1] += event.runs;
    expect(state.runs).toBe(totals[event.innings - 1]);
    if (event.innings === 2) expect(event.target).toBe(totals[0] + 1);
    if (event.gameEnded) totals.fill(0);
    p = { gameId, state };
  }
  throw Error("Game rotation failed");
});
