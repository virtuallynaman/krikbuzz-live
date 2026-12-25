import type { Chat } from "../server/src/chat.ts";
import type { Board } from "../server/src/db/predictions.ts";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect } from "vitest";
import type { Ball } from "../server/src/db/matches.ts";

export function fan(origin: string, since: number) {
  const socket = new WebSocket(
    origin.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + since,
  );
  const chats: Chat[] = [];
  const boards: Board[] = [];
  const events: Ball[] = [];
  const latencies: number[] = [];
  socket.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === "chat") {
      chats.push(event.message);
      return;
    }
    if (event.type === "leaderboard") {
      boards.push(event);
      return;
    }
    latencies.push(Date.now() - event.recordedAt);
    events.push(event);
  };
  return { socket, events, latencies, boards, chats };
}

export async function launch(url: string) {
  const child = spawn(process.execPath, ["server/dist/main.js"], {
    env: { DATABASE_URL: url, PORT: "0", HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  async function stop() {
    if (child.exitCode !== null || child.signalCode) return;
    const done = once(child, "exit");
    child.kill("SIGTERM");
    await done;
  }
  try {
    const [line] = await once(child.stdout, "data", {
      signal: AbortSignal.timeout(5000),
    });
    const port = /Listening on port (\d+)/.exec(String(line))?.[1];
    if (!port) throw Error("Server failed to start");
    return { base: "http://127.0.0.1:" + port, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

export async function exerciseFans(
  url: string,
  initialSeq: number,
  userId: string,
) {
  const count = 12;
  let app = await launch(url);
  const clients = Array.from({ length: 50 }, () => fan(app.base, initialSeq));
  try {
    await Promise.all(
      clients.map((c) =>
        once(c.socket, "open", { signal: AbortSignal.timeout(5000) }),
      ),
    );
    // First delivery can race the handshakes. Include it in ordering, exclude from live latency.
    await expect
      .poll(() => Math.min(...clients.map((c) => c.events.length)), {
        timeout: (count + 2) * 3000,
        interval: 25,
      })
      .toBeGreaterThanOrEqual(count + 1);
    const committed: Ball[] = (
      await (
        await fetch(app.base + "/api/matches/demo/balls?since=" + initialSeq)
      ).json()
    ).balls;
    const expected = committed.slice(0, count + 1);
    expect(expected).toHaveLength(count + 1);
    const delays = clients
      .flatMap((c) => {
        expect(c.events.slice(0, count + 1)).toEqual(expected);
        expect(c.socket.readyState).toBe(WebSocket.OPEN);
        expect(
          c.boards.some((b) =>
            b.leaderboard.some((entry) => entry.userId === userId),
          ),
        ).toBe(true);
        return c.latencies.slice(1, count + 1);
      })
      .sort((a, b) => a - b);
    const intervals = expected
      .slice(1)
      .map((b, i) => b.recordedAt - expected[i].recordedAt);
    console.log({
      fans: clients.length,
      observations: delays.length,
      p99Ms: delays[Math.ceil(0.99 * delays.length) - 1],
      maxMs: delays.at(-1),
      maxIntervalMs: Math.max(...intervals),
    });
    expect(delays).toHaveLength(count * 50);
    expect(delays[0]).toBeGreaterThanOrEqual(0);
    expect(delays.at(-1)).toBeLessThan(1000);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(3000);
    for (const c of clients) c.socket.close();
    await app.stop();
    app = await launch(url);
    const last = expected.at(-1)!.seq;
    const rejoining = fan(app.base, last - 3);
    clients.push(rejoining);
    await expect
      .poll(() => rejoining.events.length, { timeout: 7000 })
      .toBeGreaterThanOrEqual(5);
    expect(rejoining.events.slice(0, 3)).toEqual(expected.slice(-3));
    expect(rejoining.events.map((e) => e.seq)).toEqual(
      Array.from({ length: rejoining.events.length }, (_, i) => last - 2 + i),
    );
  } finally {
    for (const c of clients) c.socket.close();
    await app.stop();
  }
}
