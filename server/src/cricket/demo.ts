import {
  apply,
  finished,
  startInnings,
  type Delivery,
  type Innings,
} from "./score.ts";

// The same eight seeded games can be reproduced offline for commentary.
function delivery(gameId: number, state: Innings): Delivery {
  let x =
    ((gameId % 8) + 1) * 100000 +
    (state.target === null ? 0 : 10000) +
    state.deliveries;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  const roll = ((x ^ (x >>> 16)) >>> 0) % 100;
  if (roll < 4) return { kind: "wide", batRuns: 0 };
  if (roll < 7) return { kind: "noBall", batRuns: roll === 4 ? 1 : 0 };
  if (roll < 14 && !state.freeHit) return { kind: "bowled", batRuns: 0 };
  const batRuns =
    roll < 37
      ? 0
      : roll < 68
        ? 1
        : roll < 80
          ? 2
          : roll < 82
            ? 3
            : roll < 94
              ? 4
              : 6;
  return { kind: "legal", batRuns };
}

export type Position = { gameId: number; state: Innings };
export function advance(previous: Position | null) {
  let gameId = previous?.gameId ?? 1;
  let state = previous?.state ?? startInnings();
  if (finished(state)) {
    if (state.target === null) state = startInnings(state.runs + 1);
    else {
      gameId++;
      state = startInnings();
    }
  }
  const { next, event } = apply(state, delivery(gameId, state));
  return { gameId, state: next, event };
}
