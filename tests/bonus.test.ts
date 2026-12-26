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
  const { server, step } = createApp(
    pool,
    randomBytes(32),
    undefined,
    undefined,
    false,
    { push },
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
    expect(current.expires).toBeTruthy();
    expect(await post("subscribe")).toEqual(current);
    expect(await post("status")).toEqual(current);
    let ball = await step();
    while (!ball.wicket) ball = await step();
    await expect.poll(() => send.mock.calls.length).toBe(1);
    expect(JSON.parse(send.mock.calls[0][1]).seq).toBe(ball.seq);
    await notifyWicket(pool, push, { ...ball, seq: ball.seq + 1 });
    await pool.query(
      "UPDATE wicket_alerts SET last_sent=now()-interval '20 minutes'",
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
});
