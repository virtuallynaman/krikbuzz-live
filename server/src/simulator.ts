import type { SelectLine } from "./ai/commentary.ts";
import { leaderboard, type Board } from "./db/predictions.ts";
import { recordBall, type Ball } from "./db/matches.ts";
import type { Database } from "./db/database.ts";

// A single queue for the timer and admin. Keep publication in commit order
// even when two callers reach the database at almost the same time.
export function createStepper(
  pool: Database,
  publish: (ball: Ball) => void,
  publishBoard: (board: Board) => void,
  onFailure: () => void,
  select?: SelectLine,
) {
  let currentGame: number | undefined;
  let tail = Promise.resolve();
  return () => {
    const work = tail.then(async () => {
      const ball = await recordBall(pool, select);
      publish(ball);
      if (
        ball.gameId !== currentGame ||
        ball.inningsEnded ||
        ball.overComplete
      ) {
        currentGame = ball.gameId;
        // This delivery already committed. A failed snapshot must not invite a second admin step.
        try {
          const board = await leaderboard(pool, ball.matchId);
          if (board) publishBoard(board);
        } catch {
          console.error("Leaderboard refresh failed");
          onFailure();
        }
      }
      return ball;
    });
    tail = work.then(() => {}, onFailure);
    return work;
  };
}

export function startSimulator(step: () => Promise<Ball>) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function tick() {
    const start = performance.now();
    await step().catch(() => console.error("Simulator transaction failed"));
    if (!stopped)
      timer = setTimeout(
        tick,
        Math.max(100, 2500 - (performance.now() - start)),
      );
  }
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
