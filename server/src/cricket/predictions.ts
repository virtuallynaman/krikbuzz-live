import type { Ball } from "../db/matches.ts";
import { oversPerInnings } from "./score.ts";

export const buckets = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof buckets)[number];
export function points(choice: Bucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10, 3, 0][Math.abs(buckets.indexOf(choice) - actual)];
}

// Use the last delivery's over, even if that delivery didn't count as legal.
export function nextOver(
  last: Pick<Ball, "gameId" | "innings" | "over" | "inningsEnded"> | null,
) {
  if (!last) return { gameId: 1, innings: 1, over: 1 };
  const { gameId, innings, over } = last;
  if (last.inningsEnded || over === oversPerInnings) {
    return innings === 1
      ? { gameId, innings: 2, over: 1 }
      : { gameId: gameId + 1, innings: 1, over: 1 };
  }
  return { gameId, innings, over: over + 1 };
}
