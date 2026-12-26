// Read-only. Run against a deployment you own with a time-synchronized client.
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { fan } from "./fan.ts";
import type { Ball } from "../server/src/db/matches.ts";

const origin = new URL(process.argv[2]).origin;
assert(origin.startsWith("https://"));
async function get(path: string) {
  const res = await fetch(origin + "/api" + path, {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  assert.equal(res.status, 200);
  return res.json();
}
assert.deepEqual(await get("/health"), { status: "ok" });
assert.deepEqual(await get("/ready"), { status: "ready" });
async function cursor() {
  const { matches } = await get("/matches");
  const seq = matches.find((m: { id: string }) => m.id === "demo")?.lastSeq;
  assert(Number.isSafeInteger(seq) && seq > 0);
  return Number(seq);
}
async function waitFor(test: () => boolean, timeout: number) {
  const start = Date.now();
  while (!test()) {
    assert(
      Date.now() - start < timeout,
      "Timed out waiting for ordered deliveries",
    );
    await sleep(20);
  }
}
const since = await cursor();
const clients = Array.from({ length: 50 }, () => fan(origin, since));
try {
  await Promise.all(
    clients.map((c) =>
      once(c.socket, "open", { signal: AbortSignal.timeout(10000) }),
    ),
  );
  const skip = (await cursor()) - since;
  assert(skip >= 0);
  const count = skip + 12;
  await waitFor(() => clients.every((c) => c.events.length >= count), 42000);
  const { balls }: { balls: Ball[] } = await get(
    "/matches/demo/balls?since=" + since,
  );
  assert(balls.length >= count);
  const expected = balls.slice(0, count);
  expected.forEach((b, i) => {
    assert.equal(b.type, "ball");
    assert.equal(b.seq, since + i + 1);
    assert(b.commentary?.trim());
  });
  const delays = clients.flatMap((c) => {
    assert.equal(c.socket.readyState, WebSocket.OPEN);
    assert.deepEqual(c.events.slice(0, count), expected);
    return c.latencies.slice(skip, count);
  });
  const ticks = expected
    .slice(skip + 1)
    .map((b, i) => b.recordedAt - expected[skip + i].recordedAt);
  console.log({
    clients: clients.length,
    receptions: delays.length,
    maxMs: Math.max(...delays),
    maxIntervalMs: Math.max(...ticks),
  });
  assert.equal(delays.length, 600);
  assert(Math.min(...delays) >= 0, "Check clock synchronization");
  assert(Math.max(...delays) < 1000);
  assert(Math.max(...ticks) <= 3000);
  const last = expected.at(-1)!.seq;
  clients[0].socket.close();
  const resumed = fan(origin, last - 3);
  clients.push(resumed);
  await waitFor(() => resumed.events.length >= 4, 8000);
  assert.deepEqual(resumed.events.slice(0, 3), expected.slice(-3));
  assert.equal(resumed.events[3].seq, last + 1);
  console.log("Ordered replay and transition to live passed");
} finally {
  for (const client of clients) client.socket.close();
}
