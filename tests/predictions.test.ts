import { expect, it } from "vitest";
import {
  buckets,
  points,
  nextOver,
} from "../server/src/cricket/predictions.ts";

it.each([
  [0, 10, 3, 0],
  [5, 10, 3, 0],
  [6, 3, 10, 3],
  [10, 3, 10, 3],
  [11, 0, 3, 10],
  [36, 0, 3, 10],
])("scores all three choices for %i runs", (runs, ...expected) => {
  expect(buckets.map((b) => points(b, runs))).toEqual(expected);
});
it("targets the following over from the first delivery through the last", () => {
  expect(nextOver(null)).toEqual({ gameId: 1, innings: 1, over: 1 });
  const last = { gameId: 2, innings: 1, over: 1, inningsEnded: false };
  expect(nextOver(last)).toEqual({ gameId: 2, innings: 1, over: 2 });
  expect(nextOver({ ...last, over: 5 })).toEqual({
    gameId: 2,
    innings: 2,
    over: 1,
  });
  expect(nextOver({ ...last, inningsEnded: true })).toEqual({
    gameId: 2,
    innings: 2,
    over: 1,
  });
  expect(nextOver({ ...last, innings: 2, inningsEnded: true })).toEqual({
    gameId: 3,
    innings: 1,
    over: 1,
  });
  expect(nextOver({ ...last, innings: 2, over: 5 })).toEqual({
    gameId: 3,
    innings: 1,
    over: 1,
  });
});
