/// <reference lib="es2024.promise" />
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../server/src/app.ts";
import { createInference, type Infer } from "../server/src/ai/provider.ts";
import { database, migrate } from "../server/src/db/database.ts";
import {
  Commentary,
  offlineLine,
  rotation,
} from "../server/src/ai/commentary.ts";
import { boundary } from "../server/src/db/matches.ts";
import { startSimulator } from "../server/src/simulator.ts";
import { fan } from "./fans.ts";

const url = process.env.TEST_SOCIAL_URL;
describe.skipIf(!url)("chat and AI", () => {
  const pool = database(url ?? "postgresql://127.0.0.1:1/unused");
  const infer = vi.fn<Infer>();
  const bank = new Commentary();
  const { server, hub, step } = createApp(
    pool,
    randomBytes(32),
    infer,
    bank.select,
  );
  let base: string, token: string, other: string;
  const chat = "/api/matches/demo/chat";
  const post = (path: string, body: unknown, auth?: string) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Authorization: "Bearer " + auth } : {}),
      },
      body: JSON.stringify(body),
    });
  const send = (text: string, auth = token) => post(chat, { text }, auth);
  const history = async () =>
    (await (await fetch(base + chat)).json()).messages;
  beforeAll(async () => {
    await migrate(pool);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const a = server.address();
    if (!a || typeof a === "string") throw Error();
    base = "http://127.0.0.1:" + a.port;
    const signup = async (name: string) =>
      (
        await (
          await post("/api/auth/signup", {
            name,
            email: name + "@example.org",
            password: randomBytes(12).toString("hex"),
          })
        ).json()
      ).token;
    token = await signup("Fan");
    other = await signup("Peer");
  });
  afterAll(async () => {
    for (const ws of hub.clients) ws.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });
  beforeEach(async () => {
    infer.mockReset().mockResolvedValue({ decision: "allow" });
    await pool.query("TRUNCATE chat_attempts,chat_messages,ai_usage");
  });
  it("rejects spoofing, invalid text and unauthenticated posts before inference", async () => {
    expect((await post(chat, { text: "test" })).status).toBe(401);
    expect(
      (await post("/api/matches/fake/chat", { text: "test" }, token)).status,
    ).toBe(404);
    expect((await fetch(base + "/api/matches/fake/chat")).status).toBe(404);
    for (const body of [
      { text: " " },
      { text: "test", name: "Fake" },
      { text: 42 },
      { text: "a\nb" },
      { text: "x".repeat(281) },
    ])
      expect((await post(chat, body, token)).status).toBe(400);
    expect(infer).not.toHaveBeenCalled();
    expect(await history()).toEqual([]);
  });
  it("moderates without blocking deliveries and publishes committed chat to both clients", async () => {
    const clients = [fan(base, 0), fan(base, 0)];
    const pending = Promise.withResolvers<unknown>();
    infer.mockReturnValueOnce(pending.promise);
    try {
      await Promise.all(clients.map((c) => once(c.socket, "open")));
      const request = send("  Bhai kya bakwaas bowling hai, six maar!  ");
      await expect.poll(() => infer.mock.calls.length).toBe(1);
      expect(infer).toHaveBeenCalledWith(
        "chat",
        expect.stringContaining('"name":"Fan"'),
      );
      const first = await step();
      expect(await history()).toEqual([]);
      for (const c of clients) expect(c.chats).toEqual([]);
      pending.resolve({ decision: "allow" });
      const response = await request;
      expect(response.status).toBe(201);
      const { message } = await response.json();
      expect(message).toEqual({
        id: expect.any(Number),
        matchId: "demo",
        name: "Fan",
        text: "Bhai kya bakwaas bowling hai, six maar!",
        sentAt: expect.any(String),
      });
      expect(await history()).toEqual([message]);
      const second = await step();
      for (const c of clients) {
        await expect.poll(() => c.events.length).toBe(2);
        expect(c.events).toEqual([first, second]);
        expect(c.chats).toEqual([message]);
      }
    } finally {
      pending.resolve({ decision: "block" });
      for (const c of clients) c.socket.close();
    }
  });
  it("fails closed on abuse, invalid responses, outages and insert failure", async () => {
    const c = fan(base, (await boundary(pool, "demo"))!);
    try {
      await once(c.socket, "open");
      infer
        .mockResolvedValueOnce({ decision: "block" })
        .mockResolvedValueOnce({ decision: "allow", extra: true })
        .mockResolvedValueOnce("allow")
        .mockRejectedValueOnce(Error("timeout"));
      expect((await send("Tu chutiya hai, chup kar saale")).status).toBe(422);
      for (let i = 0; i < 3; i++) expect((await send("Test")).status).toBe(503);
      await pool.query(
        "ALTER TABLE chat_messages ADD CONSTRAINT deny CHECK(false)",
      );
      try {
        expect((await send("Test")).status).toBe(503);
      } finally {
        await pool.query("ALTER TABLE chat_messages DROP CONSTRAINT deny");
      }
      expect((await send("Another")).status).toBe(429);
      expect(await history()).toEqual([]);
      expect(c.chats).toEqual([]);
    } finally {
      c.socket.close();
    }
  });
  it("admits five of twelve concurrent attempts per account and slides one slot at a time", async () => {
    const statuses = (
      await Promise.all(
        Array.from({ length: 12 }, () =>
          send("Run him out, destroy those stumps!"),
        ),
      )
    ).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    expect(infer).toHaveBeenCalledTimes(5);
    await pool.query(
      "UPDATE chat_attempts SET attempted_at=now()-interval '11 seconds' WHERE ctid=(SELECT ctid FROM chat_attempts ORDER BY attempted_at LIMIT 1)",
    );
    expect((await send("Ok")).status).toBe(201);
    expect((await send("Wait")).status).toBe(429);
    expect((await send("Hello", other)).status).toBe(201);
    expect(await history()).toHaveLength(7);
  });
  const config = { account: "a".repeat(32), token: "test" };
  it("reserves daily capacity atomically across restarts and keeps tasks separate", async () => {
    const request = vi.fn(async () =>
      Response.json({
        success: true,
        result: {
          choices: [{ message: { content: '{"decision":"allow"}' } }],
          usage: { prompt_tokens: 100, completion_tokens: 10 },
        },
      }),
    );
    await pool.query(
      "INSERT INTO ai_usage VALUES ((now() AT TIME ZONE 'UTC')::date,'chat',1,3997000)",
    );
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        createInference(pool, config, request)("chat", "ok"),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(
      (await pool.query("SELECT attempts,millineurons FROM ai_usage")).rows,
    ).toEqual([{ attempts: 2, millineurons: 3998182 }]);
    await createInference(pool, config, request)("ask", "test");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("retains failed reservations, limits in-flight calls and pauses after upstream 429", async () => {
    const pending = Promise.withResolvers<void>();
    const request = vi.fn(async () => {
      await pending.promise;
      return new Response(null, { status: 429 });
    });
    const ai = createInference(pool, config, request);
    const jobs = Promise.allSettled(
      Array.from({ length: 6 }, () => ai("chat", "test")),
    );
    await expect(ai("chat", "test")).rejects.toThrow("unavailable");
    pending.resolve();
    expect((await jobs).every((r) => r.status === "rejected")).toBe(true);
    await expect(ai("ask", "test")).rejects.toThrow("unavailable");
    expect(request).toHaveBeenCalledTimes(6);
    expect(
      (await pool.query("SELECT millineurons FROM ai_usage")).rows[0]
        .millineurons,
    ).toBeGreaterThan(12000);
  });

  it("answers from one current-game snapshot, caching intent only across deliveries and loops", async () => {
    const path = "/api/matches/demo/ask";
    const ask = async (question: string) =>
      (await post(path, { question })).json();
    expect((await post(path, { question: "  " })).status).toBe(400);
    expect(
      (await post(path, { question: "score", intent: "target" })).status,
    ).toBe(400);
    expect(
      (await post("/api/matches/other/ask", { question: "score" })).status,
    ).toBe(404);
    expect(await ask("Who won last year's tournament?")).toEqual({
      answer: expect.stringContaining("I can only"),
    });
    expect(infer).not.toHaveBeenCalled();
    async function advanceTo(n: number) {
      for (let i = (await boundary(pool, "demo"))!; i < n; i++) await step();
    }
    const top = "Who is the top scorer?";
    await advanceTo(7);
    infer.mockResolvedValueOnce({ intent: "top_scorer" });
    expect(await ask(top)).toEqual({
      answer: "Aarav leads this game with 6 runs.",
    });
    await advanceTo(9);
    expect(await ask(top)).toEqual({
      answer: "Aarav and Dev lead this game with 6 runs each.",
    });
    expect(infer).toHaveBeenCalledTimes(1);
    infer.mockResolvedValueOnce({ intent: "last_over" });
    expect(await ask("Pichhle over mein kitne run bane?")).toEqual({
      answer: "Mumbai Mavericks scored 7 runs in over 1 of innings 1.",
    });
    infer.mockResolvedValueOnce({ intent: "current_score", answer: "999" });
    expect(await ask("What's the score?")).toEqual({
      answer: "Mumbai Mavericks are 13/0 after 1.2 overs.",
    });
    await advanceTo(32);
    infer.mockRejectedValueOnce(Error("quota"));
    expect(await ask("What is the target?")).toEqual({
      answer: "Target 45. Bengaluru Blazers need 41 more to win.",
    });
    await advanceTo(63);
    expect(await ask(top)).toEqual({
      answer: "Aarav leads this game with 2 runs.",
    });
  });

  it("keeps an entire reviewed rotation while generation stalls, rejects bad lines and reloads the cache", async () => {
    await bank.load(pool);
    expect(
      (
        await pool.query(
          "SELECT * FROM commentary WHERE cardinality(reviewed)>=2",
        )
      ).rowCount,
    ).toBe(222);
    const [event, next] = rotation().values();
    const before = bank.select(event, 2);
    expect(before).toBe(offlineLine(event, 2));
    const pending = Promise.withResolvers<unknown>();
    const refilling = bank.refill(pool, () => pending.promise);
    const ball = await step();
    expect(ball.commentary).toContain(ball.batter);
    expect(bank.select(event, 2)).toBe(before);
    pending.resolve({
      lines: [
        "Raj to Aarav, a no-ball, one extra",
        "Aarav faces Raj, one extra for a no-ball.",
      ],
    });
    await refilling;
    expect(bank.select(event, 2)).toBe("Raj to Aarav, a no-ball, one extra.");
    const restarted = new Commentary();
    await restarted.load(pool);
    expect(restarted.select(event, 2)).toBe(bank.select(event, 2));
    await expect(
      restarted.refill(pool, async () => {
        throw Error("provider down");
      }),
    ).rejects.toThrow();
    expect(restarted.select(next, 2)).toBe(offlineLine(next, 2));
    await restarted.refill(pool, async () => ({
      lines: ["Made up", "999 runs"],
    }));
    expect(
      (await pool.query("SELECT * FROM commentary WHERE generated IS NOT NULL"))
        .rowCount,
    ).toBe(1);
    await pool.query(
      "UPDATE commentary SET generated=ARRAY['999','fake'] WHERE generated IS NOT NULL",
    );
    await restarted.load(pool);
    expect(restarted.select(event, 2)).toBe(before);
    await restarted.refill(pool, async () => ({
      lines: [
        "Raj to Aarav, a no-ball, one extra",
        "Aarav faces Raj, one extra for a no-ball.",
      ],
    }));
    expect(restarted.select(event, 2)).toBe(
      "Raj to Aarav, a no-ball, one extra.",
    );
    const { balls } = await (
      await fetch(base + "/api/matches/demo/balls?since=" + (ball.seq - 1))
    ).json();
    expect(balls).toEqual([ball]);
  });

  it("keeps 50 clients current with six concurrent AI calls and chat broadcasts", async () => {
    await bank.load(pool);
    const since = (await boundary(pool, "demo"))!;
    const clients = Array.from({ length: 50 }, () => fan(base, since));
    const pending = Promise.withResolvers<void>();
    const request = vi.fn<typeof fetch>(async (_, options) => {
      const [message] = JSON.parse(String(options?.body)).messages;
      await pending.promise;
      const response = message.content.includes("Classify cricket chat")
        ? { decision: "allow" }
        : message.content.includes("Classify a cricket question")
          ? { intent: "wickets" }
          : { lines: ["invalid", "invalid"] };
      return Response.json({ result: { response: JSON.stringify(response) } });
    });
    infer.mockImplementation(createInference(pool, config, request));
    let stop: (() => void) | undefined;
    try {
      await Promise.all(clients.map((c) => once(c.socket, "open")));
      const refill = bank.refill(pool, infer);
      const question = post("/api/matches/demo/ask", {
        question: "How many wickets have fallen?",
      });
      const posts = Promise.all(
        Array.from({ length: 4 }, (_, i) => send("Shot " + i)),
      );
      await expect.poll(() => request.mock.calls.length).toBe(6);
      stop = startSimulator(step);
      await expect
        .poll(() => clients.every((c) => c.events.length >= 1), {
          timeout: 1000,
          interval: 10,
        })
        .toBe(true);
      pending.resolve();
      await refill;
      expect(await (await question).json()).toEqual({
        answer: expect.stringContaining("wicket"),
      });
      expect((await posts).map((r) => r.status)).toEqual([201, 201, 201, 201]);
      await expect
        .poll(() => clients.every((c) => c.events.length >= 3), {
          timeout: 6200,
        })
        .toBe(true);
      const { balls } = await (
        await fetch(base + "/api/matches/demo/balls?since=" + since)
      ).json();
      const messages = await history();
      expect(messages).toHaveLength(4);
      for (const c of clients) {
        expect(c.events).toEqual(balls);
        expect(c.chats.sort((a, b) => a.id - b.id)).toEqual(messages);
      }
      const delays = clients.flatMap((c) => c.latencies);
      const maxIntervalMs = Math.max(
        balls[2].recordedAt - balls[1].recordedAt,
        balls[1].recordedAt - balls[0].recordedAt,
      );
      console.log({
        mixedReceptions: delays.length,
        maxMs: Math.max(...delays),
        maxIntervalMs,
      });
      expect(Math.max(...delays)).toBeLessThan(1000);
      expect(maxIntervalMs).toBeLessThanOrEqual(3000);
    } finally {
      pending.resolve();
      stop?.();
      for (const c of clients) c.socket.close();
    }
  }, 12000);
});
