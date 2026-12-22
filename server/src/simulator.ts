import { recordBall, type Ball } from "./db/matches.ts";
import type { Database } from "./db/database.ts";

export function startSimulator(
  pool: Database,
  publish: (ball: Ball) => void,
  onFailure: () => void,
) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function tick() {
    const start = performance.now();
    try {
      const ball = await recordBall(pool);
      if (!stopped) publish(ball);
    } catch {
      // A disconnected COMMIT can have an unknown outcome. Force recovery from PostgreSQL.
      if (!stopped) onFailure();
    }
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
