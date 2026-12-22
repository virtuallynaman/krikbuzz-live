import { it, expect, describe, beforeAll, afterAll } from "vitest";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createApp } from "../server/src/app.ts";
import { createAdmin, issueToken } from "../server/src/auth.ts";
import { database, migrate } from "../server/src/db/database.ts";
import { boundary } from "../server/src/db/matches.ts";
import { fan } from "./fans.ts";

const url = process.env.TEST_FEATURES_URL;
describe.skipIf(!url)("fan and admin API", () => {
  const pool = database(url ?? "postgresql://127.0.0.1:1/unused");
  const key = randomBytes(32);
  const { server, hub, step } = createApp(pool, key);
  let base: string;
  const password = randomBytes(16).toString("hex");
  const account = { email: "fan@example.org", password, name: "Fan One" };
  const admin = { email: "admin@example.org", password };
  const match = "/api/matches/demo";
  const simulate = match + "/simulate";
  let token: string, adminToken: string, userId: string;
  const post = (
    path: string,
    body: unknown,
    auth?: string,
    extra: Record<string, string> = {},
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(auth ? { authorization: "Bearer " + auth } : {}),
        ...extra,
      },
      body: JSON.stringify(body),
    });
  beforeAll(async () => {
    await migrate(pool);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const a = server.address();
    if (!a || typeof a === "string") throw Error();
    base = "http://127.0.0.1:" + a.port;
    await createAdmin(pool, admin.email, password);
    adminToken = (await (await post("/api/auth/login", admin)).json()).token;
    const signup = await (await post("/api/auth/signup", account)).json();
    token = signup.token;
    userId = signup.user.id;
  });
  afterAll(async () => {
    for (const ws of hub.clients) ws.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });
  it("returns the literal signup and login shape, normalizes email and stores only password hashes", async () => {
    const creds = { ...account, email: "  Second@Example.org " };
    const signups = await Promise.all([
      post("/api/auth/signup", creds),
      post("/api/auth/signup", creds),
    ]);
    expect(signups.map((r) => r.status).sort()).toEqual([201, 409]);
    const response = signups.find((r) => r.ok)!;
    const body = await response.json();
    expect(body).toEqual({
      token: expect.any(String),
      user: {
        role: "fan",
        id: expect.any(String),
        name: account.name,
        email: "second@example.org",
      },
    });
    const login = await post("/api/auth/login", {
      email: "SECOND@EXAMPLE.ORG",
      password,
    });
    expect(login.status).toBe(200);
    expect(await login.json()).toEqual({
      token: expect.any(String),
      user: body.user,
    });
    const hashes = (
      await pool.query("SELECT password_hash FROM users")
    ).rows.map((r) => r.password_hash);
    expect(hashes.every((s) => s.startsWith("$argon2id$"))).toBe(true);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
  it("rejects role injection, malformed bodies, weak credentials and invalid logins", async () => {
    for (const change of [
      { role: "admin" },
      { password: "weak" },
      { email: "bad" },
      { name: " " },
    ])
      expect(
        (await post("/api/auth/signup", { ...account, ...change })).status,
      ).toBe(400);
    expect(
      (
        await fetch(base + "/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{",
        })
      ).status,
    ).toBe(400);
    for (const bad of [
      { email: admin.email, password: password + "x" },
      { email: "unknown@example.org", password },
    ])
      expect((await post("/api/auth/login", bad)).status).toBe(401);
    await expect(createAdmin(pool, account.email, password)).rejects.toThrow();
  });
  it("denies missing, invalid, expired, deleted and non-admin identities without advancing the match", async () => {
    const before = await boundary(pool, "demo");
    const signup = await (
      await post("/api/auth/signup", {
        ...account,
        email: "removed@example.org",
      })
    ).json();
    await pool.query("DELETE FROM users WHERE id=$1", [signup.user.id]);
    for (const bad of [
      undefined,
      "malformed",
      token + "x",
      await issueToken(userId, key, "-5s"),
      signup.token,
    ]) {
      expect((await post(simulate, {}, bad)).status).toBe(401);
    }
    expect((await post(simulate, { role: "admin" }, token)).status).toBe(403);
    expect(
      (await post("/api/matches/missing/simulate", {}, adminToken)).status,
    ).toBe(404);
    expect(await boundary(pool, "demo")).toBe(before);
  });
  it("uses the latest DB role and broadcasts committed admin and timer deliveries once in order", async () => {
    await pool.query("UPDATE users SET role='fan' WHERE email=$1", [
      admin.email,
    ]);
    expect((await post(simulate, {}, adminToken)).status).toBe(403);
    await pool.query("UPDATE users SET role='admin' WHERE email=$1", [
      admin.email,
    ]);
    const start = (await boundary(pool, "demo"))!;
    const c = fan(base, start);
    try {
      await once(c.socket, "open");
      const results = await Promise.all([
        post(simulate, {}, adminToken),
        post(simulate, {}, adminToken),
        step(),
      ]);
      expect(results[0].status).toBe(200);
      expect(results[1].status).toBe(200);
      const balls = [
        (await results[0].json()).ball,
        (await results[1].json()).ball,
        results[2],
      ].sort((a, b) => a.seq - b.seq);
      await expect.poll(() => c.events.length).toBe(3);
      expect(c.events).toEqual(balls);
      expect(c.events.map((b) => b.seq)).toEqual([
        start + 1,
        start + 2,
        start + 3,
      ]);
    } finally {
      c.socket.close();
    }
  });
  const predictions = match + "/predictions";
  const pick = { innings: 1, over: 2, bucket: "11+" };
  const board = async () => (await fetch(base + match + "/leaderboard")).json();
  const mine = async () =>
    (
      await (
        await fetch(base + predictions, {
          headers: { authorization: "Bearer " + token },
        })
      ).json()
    ).predictions;
  // Fixed positions in the first three seeded games. Do not use the application
  // scoring functions to compute expected points.
  async function advanceTo(seq: number) {
    const current = (await boundary(pool, "demo"))!;
    expect(current).toBeLessThanOrEqual(seq);
    for (let n = current; n < seq; n++) await step();
  }
  it("protects predictions and validates the exact three fields and target", async () => {
    await advanceTo(3);
    expect((await post(predictions, pick)).status).toBe(401);
    expect((await post(predictions, pick, adminToken)).status).toBe(403);
    expect(
      (await post("/api/matches/none/predictions", pick, token)).status,
    ).toBe(404);
    expect((await fetch(base + "/api/matches/none/leaderboard")).status).toBe(
      404,
    );
    expect((await fetch(base + predictions)).status).toBe(401);
    for (const change of [
      { bucket: "11" },
      { bucket: null },
      { over: "2" },
      { over: 0 },
      { over: 6 },
      { innings: 3 },
      { innings: 1.2 },
      { points: 10 },
      { userId },
    ]) {
      expect(
        (await post(predictions, { ...pick, ...change }, token)).status,
      ).toBe(400);
    }
    for (const change of [{ innings: 2 }, { over: 1 }, { over: 3 }])
      expect(
        (await post(predictions, { ...pick, ...change }, token)).status,
      ).toBe(409);
    expect(
      (await post(predictions, pick, token, { "X-Game-Id": "2" })).status,
    ).toBe(409);
    expect(await mine()).toEqual([]);
    expect(await board()).toEqual({
      gameId: 1,
      throughSeq: 3,
      leaderboard: [],
    });
  });
  it("accepts one of 16 concurrent submissions and scores each user once after commit", async () => {
    await advanceTo(7);
    const results = await Promise.all(
      Array.from({ length: 16 }, () => post(predictions, pick, token)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(15);
    expect(await results.find((r) => r.ok)!.json()).toEqual({
      prediction: {
        gameId: 1,
        ...pick,
        overRuns: null,
        points: null,
        voided: false,
      },
    });
    for (const [name, bucket] of [
      ["Near", "6-10"],
      ["Miss", "0-5"],
    ]) {
      const fan = await (
        await post("/api/auth/signup", {
          name,
          email: name + "@example.org",
          password,
        })
      ).json();
      expect(
        (await post(predictions, { ...pick, bucket }, fan.token)).status,
      ).toBe(201);
    }
    await advanceTo(12);
    expect((await board()).leaderboard).toEqual([]);
    await pool.query(
      "ALTER TABLE predictions ADD CONSTRAINT fail_award CHECK(points IS NULL)",
    );
    try {
      expect((await post(simulate, {}, adminToken)).status).toBe(503);
      expect(await boundary(pool, "demo")).toBe(12);
      expect((await mine())[0].points).toBeNull();
    } finally {
      await pool.query("ALTER TABLE predictions DROP CONSTRAINT fail_award");
    }
    const client = fan(base, 12);
    try {
      await once(client.socket, "open");
      const ball = await step();
      expect(ball.seq).toBe(13);
      await expect.poll(() => client.boards.length).toBe(1);
      expect(client.events).toEqual([ball]);
      const json = await board();
      expect(json.leaderboard).toEqual([
        { userId, name: "Fan One", points: 10 },
        { userId: expect.any(String), name: "Near", points: 3 },
        { userId: expect.any(String), name: "Miss", points: 0 },
      ]);
      expect(client.boards[0]).toEqual({ type: "leaderboard", ...json });
      expect(await mine()).toHaveLength(1);
    } finally {
      client.socket.close();
    }
  });
  // Put both writers behind a held match lock, then release them in known order.
  async function race(choice: typeof pick, deliveryFirst: boolean) {
    const lock = await pool.connect();
    await lock.query("BEGIN");
    const waitFor = async (n: number) =>
      expect
        .poll(
          async () =>
            (
              await pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity
   WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM matches WHERE id=%FOR UPDATE%'`)
            ).rows[0].n,
          { interval: 20, timeout: 2000 },
        )
        .toBe(n);
    const submit = () => post(predictions, choice, token);
    try {
      await lock.query("SELECT id FROM matches WHERE id='demo' FOR UPDATE");
      const first = deliveryFirst ? step() : submit();
      await waitFor(1);
      const second = deliveryFirst ? submit() : step();
      await waitFor(2);
      await lock.query("COMMIT");
      const [response, ball] = await Promise.all(
        deliveryFirst ? [second, first] : [first, second],
      );
      expect(response).toHaveProperty("status", deliveryFirst ? 409 : 201);
      expect(ball).toMatchObject({
        innings: choice.innings,
        over: choice.over,
        ball: 1,
      });
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
  }
  it("orders prediction and simulator row locks both ways", async () => {
    await advanceTo(13);
    await race({ ...pick, over: 3 }, false);
    await advanceTo(19);
    await race({ ...pick, over: 4 }, true);
    expect((await mine()).map((p: { points: number }) => p.points)).toEqual([
      10, 3,
    ]);
  });
  it("locks on a first-ball wide and awards actual runs on a partial winning over", async () => {
    await advanceTo(30);
    expect(
      (await post(predictions, { ...pick, innings: 2, over: 1 }, token)).status,
    ).toBe(201);
    await advanceTo(56);
    const choice = { innings: 2, over: 5, bucket: "6-10" };
    expect((await post(predictions, choice, token)).status).toBe(201);
    const delivery = await step();
    expect(delivery).toMatchObject({
      kind: "wide",
      over: 5,
      ball: 1,
      isLegal: false,
    });
    const other = await (
      await post("/api/auth/signup", { ...account, email: "late@example.org" })
    ).json();
    expect((await post(predictions, choice, other.token)).status).toBe(409);
    await advanceTo(61);
    expect((await mine()).at(-1).points).toBeNull();
    expect(await step()).toMatchObject({
      gameEnded: true,
      overComplete: false,
    });
    expect((await mine()).at(-1)).toMatchObject({ points: 10, overRuns: 6 });
    expect((await board()).leaderboard[0].points).toBe(33);
  });
  it("separates games, rejects stale game headers and voids an unplayed over", async () => {
    await advanceTo(62);
    expect(
      (
        await post(predictions, { ...pick, over: 1 }, token, {
          "X-Game-Id": "2",
        })
      ).status,
    ).toBe(201);
    await step();
    expect(await board()).toMatchObject({ gameId: 2, leaderboard: [] });
    expect(
      (await post(predictions, pick, token, { "X-Game-Id": "1" })).status,
    ).toBe(409);
    expect((await post(predictions, pick, token)).status).toBe(201);
    await advanceTo(75);
    expect((await board()).leaderboard[0].points).toBe(6);
    await advanceTo(180);
    expect(
      (await post(predictions, { ...pick, innings: 2, over: 5 }, token)).status,
    ).toBe(201);
    await advanceTo(184);
    expect(await mine()).toEqual([
      expect.objectContaining({ gameId: 3, voided: true, points: null }),
    ]);
    expect((await board()).leaderboard).toEqual([]);
  }, 15000);
});
