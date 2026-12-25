// Explicit opt-in only. Real inference, disposable PostgreSQL and synthetic users.
// No request, response body, URL, account id or exception is logged.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { parseEnv } from "node:util";
import { samples } from "../benchmark/cases.ts";
import { createApp } from "../server/src/app.ts";
import {
  Commentary,
  offlineLine,
  rotation,
  validate,
} from "../server/src/ai/commentary.ts";
import { cloudflare, createInference } from "../server/src/ai/provider.ts";
import { database, migrate } from "../server/src/db/database.ts";
import type { Ball } from "../server/src/db/matches.ts";
import { startSimulator } from "../server/src/simulator.ts";
import { fan } from "./fan.ts";

let stage = "private configuration";
let sent = 0;
let neurons = 0;
const requests: { start: number; end: number }[] = [];
const round = (n: number) => Number(n.toFixed(4));

async function verify() {
  const [flag, ...flags] = process.argv.slice(2);
  const source = flags.includes("--benchmark-env");
  const interactive = flags.includes("--interactive");
  const streamOnly = flags.includes("--stream");
  const limit = streamOnly ? 8 : interactive ? 11 : 15;
  assert(
    flag === "--live-ai" &&
      flags.every((f) =>
        ["--interactive", "--stream", "--benchmark-env"].includes(f),
      ),
  );
  const config = cloudflare(
    parseEnv(readFileSync(source ? ".env.benchmark" : ".env", "utf8")),
  );
  assert(config, "Missing credentials or free confirmation");
  const url = process.env.TEST_DATABASE_URL!;
  assert(new URL(url).hostname === "127.0.0.1");
  const pool = database(url);
  let inject429 = false;
  const labels: string[] = [];
  let halted = false;
  let timeouts = 0;
  let unreported = 0;
  const infer = createInference(pool, config, async (url, options) => {
    if (inject429) {
      inject429 = false;
      return new Response(null, { status: 429 });
    }
    // Last line of defence, including any unintended extra calls.
    assert(!halted && sent < limit && neurons < 25);
    sent++;
    const start = Date.now();
    halted = true;
    const response = await fetch(url, options).catch(() => {
      console.error(
        options?.signal?.aborted ? "Deadline exceeded" : "Transport failed",
        Date.now() - start,
        "ms",
      );
      if (options?.signal?.aborted && ++timeouts < 2) halted = false;
      throw Error("Cloudflare unavailable");
    });
    console.log("Cloudflare", sent, response.status, Date.now() - start, "ms");
    assert(response.ok);
    const { result } = await response.clone().json();
    const actual = result?.usage?.neurons;
    assert(Number.isFinite(actual) && actual > 0);
    neurons += actual;
    const raw = result.response ?? result.choices?.[0]?.message?.content;
    const parsed = JSON.parse(raw);
    if (parsed.intent) labels.push(parsed.intent);
    requests.push({ start, end: Date.now() });
    halted = false;
    return response;
  });
  const bank = new Commentary();
  const { server, hub, step } = createApp(
    pool,
    randomBytes(32),
    infer,
    bank.select,
  );
  const clients: ReturnType<typeof fan>[] = [];
  let stop: (() => void) | undefined;
  const usage = async () =>
    Number(
      (await pool.query("SELECT sum(millineurons) AS total FROM ai_usage"))
        .rows[0].total,
    ) / 1000;
  try {
    stage = "empty local database";
    assert.equal(
      (await pool.query("SELECT to_regclass('public.matches') AS existing"))
        .rows[0].existing,
      null,
    );
    await migrate(pool);
    await bank.load(pool);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port;
    const match = "/api/matches/demo";
    const post = (path: string, body: unknown, token?: string) =>
      fetch(base + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      });
    const signup = async (name: string) => {
      const response = await post("/api/auth/signup", {
        name,
        email: name + "@example.org",
        password: randomBytes(16).toString("hex"),
      });
      assert.equal(response.status, 201);
      return (await response.json()).token as string;
    };
    const tokens = [await signup("Fan"), await signup("Rival")];
    const chat = (text: string, who = 0) =>
      post(match + "/chat", { text }, tokens[who]);
    const ask = async (question: string) => {
      const response = await post(match + "/ask", { question });
      assert.equal(response.status, 200);
      return (await response.json()).answer;
    };
    const history = async (since: number): Promise<Ball[]> =>
      (await (await fetch(base + match + "/balls?since=" + since)).json())
        .balls;
    const generated = async () =>
      (
        await pool.query<{ facts: string; generated: string[] }>(
          "SELECT facts,generated FROM commentary WHERE generated IS NOT NULL",
        )
      ).rows;

    if (interactive || streamOnly) {
      for (let i = 1; i <= 9; i++) await step();
    } else {
      stage = "commentary generation";
      const seeds = rotation();
      for (let i = 1; i <= 3; i++) {
        await bank.refill(pool, infer);
        const rows = await generated();
        assert.equal(rows.length, i);
        for (const row of rows)
          assert.deepEqual(
            validate(seeds.get(row.facts)!, { lines: row.generated }),
            row.generated,
          );
      }
      stage = "commentary reload and corrupt entry refill";
      const restored = new Commentary();
      await restored.load(pool);
      for (let i = 1; i <= 9; i++) await step();
      const opening = await history(0);
      const fourth = opening[3];
      assert.notEqual(fourth.commentary, offlineLine(fourth, 4));
      assert.equal(restored.select(fourth, 4), fourth.commentary);
      const stored = (await generated()).find((r) =>
        r.generated.includes(fourth.commentary!),
      );
      assert(stored);
      await pool.query(
        "UPDATE commentary SET generated=ARRAY['invented score 999','six'] WHERE facts=$1",
        [stored.facts],
      );
      await bank.load(pool);
      assert.equal(bank.select(fourth, 4), offlineLine(fourth, 4));
      await bank.refill(pool, infer);
      const fixed = (await generated()).find((r) => r.facts === stored.facts);
      assert(fixed && validate(fourth, { lines: fixed.generated }));
      assert.deepEqual(await history(0), opening);
      console.log(
        "Commentary validated, persisted, refilled and replayed",
        round(neurons),
        "neurons",
      );

      console.log("Commentary ledger", await usage());
    }
    stage = "Ask on nine committed deliveries";
    const top = "Who is the top scorer?";
    if (!streamOnly) {
      assert.equal(
        await ask(top),
        "Aarav and Dev lead this game with 6 runs each.",
      );
      assert.equal(
        await ask("Pichhle over mein kitne run bane?"),
        "Mumbai Mavericks scored 7 runs in over 1 of innings 1.",
      );
      assert.equal(
        await ask("What is the current score?"),
        "Mumbai Mavericks are 13/0 after 1.2 overs.",
      );
      assert.match(await ask("Who will win?"), /^I can only/);
      assert.equal(sent, limit - 8);
      assert.deepEqual(labels, ["top_scorer", "last_over", "current_score"]);
      console.log(
        "Stored tie, over including extras, score and refusal passed",
      );
    }
    stage = "concurrent timer, fan-out and moderation";
    for (let i = 0; i < 50; i++) clients.push(fan(base, 9));
    await Promise.all(
      clients.map((c) =>
        once(c.socket, "open", { signal: AbortSignal.timeout(5000) }),
      ),
    );
    const cases = samples.filter((s) => s.task === "chat");
    const allowed: string[] = [];
    const start = Date.now();
    const pendingAtStart = neurons;
    stop = startSimulator(step);
    for (const [i, s] of cases.entries()) {
      // Start shortly before successive 2.5s ticks so real overlap can be measured.
      await wait(Math.max(0, start + 2200 + i * 2500 - Date.now()));
      const before = await usage();
      const count = timeouts;
      const result = await chat(s.input, i % 2);
      console.log("Moderation", i + 1, s.expected, result.status);
      if (timeouts !== count) {
        assert.equal(result.status, 503);
        unreported += (await usage()) - before;
        assert(!halted);
        continue;
      }
      assert.equal(result.status, s.expected === "allow" ? 201 : 422);
      if (s.expected === "allow") allowed.push(s.input);
    }
    console.log(
      "Moderation consumption",
      round(neurons - pendingAtStart),
      "neurons",
    );
    while (
      clients.some((c) => c.events.length < 12) &&
      Date.now() - start < 32000
    )
      await wait(20);
    stop();
    const balls = await history(9);
    assert(balls.length >= 12);

    const { messages } = await (await fetch(base + match + "/chat")).json();
    assert.deepEqual(
      messages.map((m: { text: string }) => m.text),
      allowed,
    );
    for (const c of clients) {
      assert.deepEqual(c.events, balls);
      assert.deepEqual(c.chats, messages);
    }
    const overlaps = balls.map((b) =>
      requests.some((r) => r.start <= b.recordedAt && b.recordedAt < r.end),
    );
    const delays = clients.flatMap((c) => c.latencies);
    const concurrent = clients.flatMap((c) =>
      c.latencies.filter((_, i) => overlaps[i]),
    );
    const maxIntervalMs = Math.max(
      ...balls.slice(1).map((b, i) => b.recordedAt - balls[i].recordedAt),
    );
    console.log({
      receptions: delays.length,
      maxMs: Math.max(...delays),
      overlapping: concurrent.length,
      overlapMaxMs: Math.max(...concurrent),
      maxIntervalMs,
    });
    assert(
      concurrent.length >= 50 &&
        Math.max(...delays) < 1000 &&
        maxIntervalMs <= 3000,
    );
    stage = "chase and intent cache";
    for (let n = 9 + balls.length; n < 32; n++) await step();
    assert.equal(
      await ask("What is the target?"),
      "Target 45. Bengaluru Blazers need 41 more to win.",
    );
    if (!streamOnly) {
      const {
        rows: [leader],
      } = await pool.query(
        `SELECT event->>'batter' AS name,sum((event->>'batRuns')::int) AS runs FROM balls GROUP BY 1 ORDER BY 2 DESC LIMIT 1`,
      );
      assert.equal(
        await ask(top),
        leader.name + " leads this game with " + leader.runs + " runs.",
      );
    }
    assert.equal(sent, limit - 1);
    assert.equal(labels.at(-1), "target");
    const measured = await usage();
    console.log("Pre-fault ledger", measured, "provider", round(neurons));
    stage = "rate-limit failure and cooldown";
    inject429 = true;
    assert.equal((await chat("Good fielding!")).status, 503);
    const reserved = (await usage()) - measured;
    assert(reserved > 0);
    assert.equal((await chat("Great bowling!")).status, 503);
    assert.equal(
      await ask("How many wickets have fallen?"),
      "Bengaluru Blazers have lost 0 wickets in innings 2.",
    );
    await assert.rejects(bank.refill(pool, infer));
    const during = await step();
    assert(during.commentary);
    assert.equal(sent, limit - 1);
    assert.equal(round(await usage()), round(measured + reserved));
    console.log("Local 429 failed closed. Checking recovery after 61 seconds.");
    await wait(61000);
    stage = "real recovery";
    assert.equal((await chat("Fantastic cricket!")).status, 201);
    await wait(100);
    for (const c of clients) {
      assert.deepEqual(
        c.chats.map((m) => m.text),
        [...allowed, "Fantastic cricket!"],
      );
      assert.deepEqual(c.events.at(-1), during);
    }
    const estimated = (await usage()) - reserved - unreported;
    console.log({
      calls: sent,
      reported: round(neurons),
      estimated: round(estimated),
      faultReservation: round(reserved),
      timeoutReservations: round(unreported),
    });
    assert.equal(sent, limit);
    assert(Math.abs(estimated - neurons) < 0.03);
    stage = "incomplete moderation coverage due to timeouts";
    assert.equal(timeouts, 0);
  } finally {
    if (halted)
      console.error(
        "Ledger including retained reservation",
        round(await usage().catch(() => NaN)),
      );
    stop?.();
    for (const c of clients) c.socket.close();
    for (const ws of hub.clients) ws.terminate();
    server.close();
    await pool.end();
  }
}
verify().catch(() => {
  console.error("Verification stopped at", stage, {
    attempts: sent,
    reported: round(neurons),
  });
  process.exitCode = 1;
});
