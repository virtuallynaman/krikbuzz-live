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
});
