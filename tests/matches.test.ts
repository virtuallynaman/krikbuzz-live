import { randomBytes } from "node:crypto";
import { nextOver } from "../server/src/cricket/predictions.ts";
import { follow } from "../client/src/feed.ts";
import { fan, exerciseFans } from "./fans.ts";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { once } from "node:events";
import { createApp } from "../server/src/app.ts";
import { database, migrate } from "../server/src/db/database.ts";
import {
  boundary,
  recordBall,
  history,
  type Ball,
} from "../server/src/db/matches.ts";
import { advance, type Position } from "../server/src/cricket/demo.ts";

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("disposable PostgreSQL match", () => {
  const pool = database(url ?? "postgresql://127.0.0.1:1/unused");
  const { server, hub, publish } = createApp(pool);
  let base: string;
  beforeAll(async () => {
    await Promise.all([migrate(pool), migrate(pool)]);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    base = "http://127.0.0.1:" + address.port;
  });
  afterAll(async () => {
    for (const socket of hub.clients) socket.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });
  const listing = async () =>
    (await (await fetch(base + "/api/matches")).json()).matches[0];
  const balls = async (since: number): Promise<Ball[]> =>
    (
      await (
        await fetch(base + "/api/matches/demo/balls?since=" + since)
      ).json()
    ).balls;
  it("migrates once and serves an empty match", async () => {
    expect((await fetch(base + "/api/ready")).status).toBe(503);
    expect(await listing()).toMatchObject({
      id: "demo",
      lastSeq: 0,
      lastBall: null,
    });
    expect(await balls(0)).toEqual([]);
    expect((await fetch(base + "/api/matches/unknown/balls")).status).toBe(404);
    for (const cursor of [
      "-1",
      "1.5",
      "1&since=2",
      "abc",
      "9007199254740992",
    ]) {
      expect(
        (await fetch(base + "/api/matches/demo/balls?since=" + cursor)).status,
      ).toBe(400);
    }
  });
  it("rolls back the entire first delivery on a late failure", async () => {
    await pool.query(
      "ALTER TABLE balls ADD CONSTRAINT fail_insert CHECK (seq <> 1)",
    );
    await expect(recordBall(pool)).rejects.toMatchObject({ code: "23514" });
    await pool.query("ALTER TABLE balls DROP CONSTRAINT fail_insert");
    expect(await boundary(pool, "demo")).toBe(0);
    for (const name of ["games", "innings", "balls"]) {
      expect((await pool.query("SELECT * FROM " + name)).rowCount).toBe(0);
    }
    expect((await recordBall(pool)).seq).toBe(1);
    expect((await fetch(base + "/api/ready")).status).toBe(200);
  });
  it("serializes competing transactions through loops and paginates an immutable snapshot", async () => {
    for (let i = 0; i < 35; i++)
      await Promise.all(Array.from({ length: 8 }, () => recordBall(pool)));
    const end = await boundary(pool, "demo");
    expect(end).toBe(281);
    const stream = history(pool, "demo", 0, end!);
    const replay = [(await stream.next()).value];
    await recordBall(pool);
    for await (const event of stream) replay.push(event);
    const all = await balls(0);
    expect(replay).toEqual(all.slice(0, 281));
    expect(all).toHaveLength(282);
    expect(await balls(279)).toEqual(all.slice(279));
    expect(await balls(282)).toEqual([]);
    expect(await listing()).toMatchObject({
      lastSeq: 282,
      lastBall: all.at(-1),
    });
    let position: Position | null = null;
    for (const [index, ball] of all.entries()) {
      const step = advance(position);
      expect(ball).toMatchObject({
        type: "ball",
        seq: index + 1,
        gameId: step.gameId,
        ...step.event,
      });
      position = { gameId: step.gameId, state: step.state };
    }
    expect(all.at(-1)!.gameId).toBeGreaterThan(4);
    expect(
      (await pool.query("SELECT * FROM games WHERE ended_at IS NOT NULL"))
        .rowCount,
    ).toBe(all.filter((b) => b.gameEnded).length);
    const restarted = database(url!);
    try {
      await migrate(restarted);
      const expected = advance(position);
      expect(await recordBall(restarted)).toMatchObject({
        seq: 283,
        gameId: expected.gameId,
        ...expected.event,
      });
    } finally {
      await restarted.end();
    }
  }, 30000);

  it("streams multiple pages in order while new commits are broadcast", async () => {
    const client = fan(base, 0);
    try {
      await once(client.socket, "open");
      for (let i = 0; i < 5; i++) publish(await recordBall(pool));
      const expected = await balls(0);
      await expect.poll(() => client.events.length).toBe(expected.length);
      expect(client.events).toEqual(expected);
      const invalid = fan(base, expected.length + 1);
      const [event] = await once(invalid.socket, "close");
      expect(event.code).toBe(1008);
    } finally {
      client.socket.close();
    }
  });
  it("reconnects the web client after a dropped socket and catches a missed gap", async () => {
    const end = await boundary(pool, "demo");
    const seen: Ball[] = [];
    const statuses: string[] = [];
    const stop = follow(
      base,
      (ball) => seen.push(ball),
      (s) => statuses.push(s),
    );
    try {
      await expect.poll(() => seen.at(-1)?.seq).toBe(end);
      const history = await balls(0);
      expect(seen).toEqual(
        history.filter((b) => b.gameId === history.at(-1)?.gameId),
      );
      expect(seen.length).toBeGreaterThan(12);
      const connected = Array.from(hub.clients);
      expect(connected).toHaveLength(1);
      connected[0].terminate();
      await expect.poll(() => statuses.at(-1)).toBe("Reconnecting…");
      const missed = [await recordBall(pool), await recordBall(pool)];
      await expect.poll(() => seen.at(-1)?.seq).toBe(end! + 2);
      expect(seen.slice(-2)).toEqual(missed);
      // Emulate a lost publication while the socket still looks healthy.
      const gap = await recordBall(pool);
      const next = await recordBall(pool);
      publish(next);
      await expect.poll(() => seen.at(-1)?.seq).toBe(next.seq);
      expect(seen.slice(-2)).toEqual([gap, next]);
      expect(new Set(seen.map((b) => b.seq)).size).toBe(seen.length);
      expect(statuses.at(-1)).toBe("Live");
    } finally {
      stop();
    }
  }, 10000);
  it("rebuilds an older truncated snapshot within the same game", async () => {
    const { lastSeq, lastBall } = await listing();
    const seen: Ball[] = [];
    const stop = follow(
      base,
      (b) => seen.push(b),
      () => {},
      undefined,
      undefined,
      lastSeq,
      lastSeq - 11,
    );
    try {
      await expect.poll(() => seen.at(-1)?.seq).toBe(lastSeq);
      expect(seen).toEqual(
        (await balls(0)).filter((b) => b.gameId === lastBall.gameId),
      );
    } finally {
      stop();
    }
  });
  it("resumes a saved score beyond the recent window before enabling live controls", async () => {
    const { lastSeq } = await listing();
    const seen: number[] = [];
    const liveAt: number[] = [];
    const since = lastSeq - 25;
    const stop = follow(
      base,
      (b) => seen.push(b.seq),
      (s) => {
        if (s === "Live") liveAt.push(seen.length);
      },
      undefined,
      undefined,
      since,
    );
    try {
      await expect.poll(() => seen.at(-1)).toBe(lastSeq);
      expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => since + i + 1));
      expect(liveAt).toEqual([25]);
    } finally {
      stop();
    }
  });
  it("delivers to 50 native clients in under 1s and replays across a process restart", async () => {
    const { lastSeq, lastBall } = await listing();
    const signup = await fetch(base + "/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "load@example.org",
        name: "Load fan",
        password: randomBytes(16).toString("hex"),
      }),
    });
    expect(signup.status).toBe(201);
    const { token, user } = await signup.json();
    const { innings, over } = nextOver(lastBall);
    const prediction = await fetch(base + "/api/matches/demo/predictions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify({ innings, over, bucket: "6-10" }),
    });
    expect(prediction.status).toBe(201);
    await exerciseFans(url!, lastSeq, user.id);
    // The last test connection closes immediately after a delivery, sometimes an innings end.
    const { rows } = await pool.query(`SELECT s.source FROM balls b
      LEFT JOIN innings_summaries s USING (match_id,seq)
      WHERE b.match_id='demo' AND b.event @> '{"inningsEnded":true}'
      ORDER BY b.seq DESC LIMIT 1`);
    expect(rows[0].source).toBe("local");
  }, 60000);
});
