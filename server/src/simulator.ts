import { recordBall, type Ball } from "./db/matches.ts";
import type { Database } from "./db/database.ts";

// A single queue for the timer and admin. Keep publication in commit order
// even when two callers reach the database at almost the same time.
export function createStepper(
  pool: Database,
  publish: (ball: Ball) => void,
  onFailure: () => void,
) {
  let tail = Promise.resolve();
  return () => {
    const work = tail.then(async () => {
      const ball = await recordBall(pool);
      publish(ball);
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
