import { recoverSummary, summarize } from "../server/src/ai/summary.ts";
import { createInference, type Infer } from "../server/src/ai/provider.ts";
import { recordBall } from "../server/src/db/matches.ts";
import { once } from "node:events";
import { randomBytes, createECDH } from "node:crypto";
import { expect, it, describe, vi, beforeAll, afterAll } from "vitest";
import { createApp } from "../server/src/app.ts";
import { database, migrate } from "../server/src/db/database.ts";
import {
  notifyWicket,
  subscription,
  configurePush,
  type Push,
} from "../server/src/push.ts";

const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/test-device",
  keys: {
    auth: randomBytes(16).toString("base64url"),
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  },
};
it("accepts known browser endpoints only and disables push without configuration", () => {
  expect(configurePush({})).toBeUndefined();
  expect(subscription.safeParse(sub).success).toBe(true);
  for (const endpoint of [
    "http://127.0.0.1/",
    "https://fcm.googleapis.com.other.example/fcm/send/id",
    "https://user@web.push.apple.com/id",
    "https://unknown.example/",
  ]) {
    expect(subscription.safeParse({ ...sub, endpoint }).success).toBe(false);
  }
});
const url = process.env.TEST_BONUS_URL;
describe.skipIf(!url)("local bonuses", () => {
  const pool = database(url ?? "postgresql://127.0.0.1:1/unused");
  const send = vi.fn<Push["send"]>().mockResolvedValue({});
  const push = { send, publicKey: "test" };
  const infer = vi.fn<Infer>();
  const { server, step } = createApp(
    pool,
    randomBytes(32),
    infer,
    undefined,
    false,
    { push, summaries: true },
  );
  let base: string;
  beforeAll(async () => {
    await migrate(pool);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    base = "http://127.0.0.1:" + address.port + "/api/matches/demo";
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });
  const post = async (action: string) =>
    (
      await fetch(base + "/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, subscription: sub }),
      })
    ).json();
  it("claims one committed wicket despite repeated signups, bounds alerts and clears stale or revoked endpoints", async () => {
    expect(await post("status")).toEqual({ expires: null });
    const current = await post("subscribe");
    const remaining = Date.parse(current.expires) - Date.now();
    expect(Math.abs(remaining - 3_600_000)).toBeLessThan(5000);
    expect(await post("subscribe")).toEqual(current);
    expect(await post("status")).toEqual(current);
    let ball = await step();
    while (!ball.wicket) ball = await step();
    await expect.poll(() => send.mock.calls.length).toBe(1);
    expect(JSON.parse(send.mock.calls[0][1]).seq).toBe(ball.seq);
    await pool.query(
      "UPDATE wicket_alerts SET last_sent=now()-interval '59 seconds'",
    );
    await notifyWicket(pool, push, { ...ball, seq: ball.seq + 1 });
    expect(send).toHaveBeenCalledOnce();
    await pool.query(
      "UPDATE wicket_alerts SET last_sent=now()-interval '60 seconds'",
    );
    await notifyWicket(pool, push, ball);
    expect(send).toHaveBeenCalledOnce();
    send.mockRejectedValueOnce({ statusCode: 410 });
    await notifyWicket(pool, push, { ...ball, seq: ball.seq + 2 });
    expect(await post("status")).toEqual({ expires: null });
    await post("subscribe");
    await post("unsubscribe");
    await notifyWicket(pool, push, { ...ball, seq: ball.seq + 3 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("persists the ordered recap once, keeps play moving, rejects invented numbers and reuses the rotation", async () => {
    const read = async () =>
      (await (await fetch(base + "/summary")).json()).summary;
    expect(await read()).toBeNull();
    const pending = Promise.withResolvers<unknown>();
    infer.mockReturnValueOnce(pending.promise);
    let ball = await step();
    while (!ball.inningsEnded) ball = await step();
    await expect.poll(() => infer.mock.calls.length).toBe(1);
    expect((await read()).pending).toBe(true);
    expect((await step()).seq).toBe(ball.seq + 1);
    await summarize(pool, infer, ball);
    pending.resolve({ headline: 1, highlights: [2, 0, 1] });
    await expect.poll(async () => (await read()).ai).toBe(true);
    const first = await read();
    expect(first.highlights).toEqual([
      "Akash took 2 wickets.",
      "Aarav scored 14 runs off the bat.",
      "Over 2 brought 14 runs.",
    ]);
    expect(first.headline).toContain("Target set at 45");
    await recoverSummary(pool, infer);
    expect(infer).toHaveBeenCalledOnce();
    expect(await read()).toEqual(first);
    infer.mockResolvedValueOnce({ headline: 0, highlights: [1, 2, 999] });
    do {
      ball = await step();
    } while (!ball.inningsEnded);
    await expect.poll(async () => (await read()).seq).toBe(ball.seq);
    await expect.poll(async () => (await read()).pending).toBe(false);
    const fallback = await read();
    expect(fallback.ai).toBe(false);
    expect(fallback.highlights).toHaveLength(3);
    expect(JSON.stringify(fallback)).not.toContain("999");
    do {
      ball = await recordBall(pool);
    } while (ball.gameId !== 9 || !ball.inningsEnded);
    await summarize(pool, infer, ball);
    expect((await read()).highlights).toEqual(first.highlights);
    expect(infer).toHaveBeenCalledTimes(2);
  }, 20000);
  it("cannot spend interactive quota or expand the shared background ceiling", async () => {
    await pool.query(
      "INSERT INTO ai_usage VALUES((now() AT TIME ZONE 'UTC')::date,'commentary',1,1500000)",
    );
    const send = vi.fn();
    const ai = createInference(pool, { account: "fake", token: "fake" }, send);
    await expect(ai("summary", "test")).rejects.toThrow("budget");
    expect(send).not.toHaveBeenCalled();
  });
});
