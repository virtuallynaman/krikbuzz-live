// Measure a conservative commit-to-receipt bound without synchronizing clocks.
// Use only on your own deployment. One extra reader samples the committed cursor.
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { fan } from "./fan.ts";
import type { Ball } from "../server/src/db/matches.ts";

const origin = new URL(process.argv[2]).origin;
assert(origin.startsWith("https://"));

async function read(path: string) {
  const res = await fetch(origin + "/api/" + path, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  return res.json();
}

async function sample() {
  const sent = performance.now();
  const { matches } = await read("matches");
  const seq = matches.find((m: { id: string }) => m.id === "demo")?.lastSeq;
  assert(Number.isSafeInteger(seq) && seq > 0);
  return { sent, seq: Number(seq) };
}

const start = await sample();
const viewers = Array.from({ length: 50 }, () => {
  const client = fan(origin, start.seq);
  const times = new Map<number, number>();
  client.socket.addEventListener("message", (event) => {
    const received = performance.now();
    const ball = JSON.parse(event.data);
    if (ball.type === "ball" && !times.has(ball.seq))
      times.set(ball.seq, received);
  });
  return { client, times };
});
try {
  await Promise.all(
    viewers.map(({ client }) =>
      once(client.socket, "open", { signal: AbortSignal.timeout(10000) }),
    ),
  );
  const boundary = await sample();
  const end = boundary.seq + 12;
  const probes = [boundary];
  while (viewers.some(({ times }) => !times.has(end))) {
    assert(performance.now() - boundary.sent < 42000, "Missing live events");
    await sleep(180);
    probes.push(await sample());
  }
  const { balls }: { balls: Ball[] } = await read(
    "matches/demo/balls?since=" + start.seq,
  );
  const expected = balls.slice(0, end - start.seq);
  assert.equal(expected.length, end - start.seq);
  expected.forEach((ball, i) => assert.equal(ball.seq, start.seq + i + 1));
  const live = expected.slice(-12);
  const ticks = live
    .slice(1)
    .map((ball, i) => ball.recordedAt - live[i].recordedAt);
  const bounds = viewers.flatMap(({ client, times }) => {
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    assert.deepEqual(client.events.slice(0, expected.length), expected);
    return live.map(({ seq }) => {
      // A request that saw an earlier cursor necessarily began before commit.
      const probe = probes.findLast((p) => p.seq < seq);
      const received = times.get(seq);
      assert(probe && received !== undefined && received >= probe.sent);
      return received - probe.sent;
    });
  });
  console.log({
    from: boundary.seq + 1,
    to: end,
    receptions: bounds.length,
    maxCommitToReceiptBoundMs: Math.ceil(Math.max(...bounds)),
    maxTickMs: Math.max(...ticks),
  });
  assert.equal(bounds.length, 600);
  assert(Math.max(...bounds) < 1000);
  assert(Math.max(...ticks) <= 3000);
  viewers[0].client.socket.close();
  const resumed = fan(origin, end - 3);
  try {
    const deadline = performance.now() + 8000;
    while (resumed.events.length < 4) {
      assert(performance.now() < deadline, "Missing replay or live transition");
      await sleep(30);
    }
    assert.deepEqual(resumed.events.slice(0, 3), live.slice(-3));
    assert.equal(resumed.events[3].seq, end + 1);
    console.log("Ordered replay followed by live delivery passed");
  } finally {
    resumed.socket.close();
  }
} finally {
  for (const { client } of viewers) client.socket.close();
}
