import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import * as webpush from "web-push";
import { z } from "zod";
import { transaction, type Database } from "./db/database.ts";
import type { Ball } from "./db/matches.ts";

export type Push = {
  publicKey: string;
  send: (
    subscription: webpush.PushSubscription,
    payload: string,
  ) => Promise<unknown>;
};

export function configurePush(env: NodeJS.ProcessEnv): Push | undefined {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  } = env;
  if (!subject || !publicKey || !privateKey) return;
  const vapidDetails = { subject, publicKey, privateKey };
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch {
    console.warn("Invalid VAPID settings. Wicket alerts disabled.");
    return;
  }
  return {
    publicKey,
    send: (sub, data) =>
      webpush.sendNotification(sub, data, {
        vapidDetails,
        TTL: 45,
        topic: "demo-wicket",
        timeout: 5000,
      }),
  };
}

// Only send to known browser push services, never arbitrary subscription URLs.
export const subscription = z.object({
  endpoint: z
    .string()
    .max(1800)
    .regex(
      /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/|web\.push\.apple\.com\/)[a-zA-Z0-9_:=/-]+$/,
    ),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z.string().regex(/^B[\w-]{86}$/),
  }),
});
type Row = { endpoint: string; auth: string; p256dh: string; expires_at: Date };

export function registerPush(app: Express, pool: Database, push?: Push) {
  const path = "/api/matches/demo/push";
  app.get(path, (_req, res) => {
    res.json({ publicKey: push?.publicKey ?? null });
  });
  app.post(
    path,
    rateLimit({ windowMs: 60000, limit: 30 }),
    async (req, res) => {
      const input = z
        .object({
          action: z.enum(["status", "subscribe", "unsubscribe"]),
          subscription,
        })
        .safeParse(req.body);
      if (!input.success) {
        res.status(400).json({ error: "Unsupported push subscription." });
        return;
      }
      const {
        action,
        subscription: {
          endpoint,
          keys: { auth, p256dh },
        },
      } = input.data;
      if (action === "unsubscribe") {
        await pool.query(
          "DELETE FROM wicket_alerts WHERE endpoint=$1 AND auth=$2",
          [endpoint, auth],
        );
        res.json({ expires: null });
        return;
      }
      if (action === "status") {
        const { rows } = await pool.query<Row>(
          "SELECT expires_at FROM wicket_alerts WHERE endpoint=$1 AND auth=$2 AND expires_at>now()",
          [endpoint, auth],
        );
        res.json({ expires: rows[0]?.expires_at ?? null });
        return;
      }
      if (!push) {
        res.status(503).json({ error: "Alerts unavailable." });
        return;
      }
      const row = await transaction(pool, async (client) => {
        await client.query(
          "LOCK TABLE wicket_alerts IN SHARE ROW EXCLUSIVE MODE",
        );
        await client.query("DELETE FROM wicket_alerts WHERE expires_at<=now()");
        const { rows } = await client.query<Row>(
          `INSERT INTO wicket_alerts(endpoint,auth,p256dh)
     SELECT $1,$2,$3 WHERE (SELECT count(*) FROM wicket_alerts)<500 OR EXISTS(SELECT FROM wicket_alerts WHERE endpoint=$1)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh WHERE wicket_alerts.auth=excluded.auth
     RETURNING expires_at`,
          [endpoint, auth, p256dh],
        );
        return rows[0];
      });
      if (!row) {
        res
          .status(409)
          .json({ error: "Cannot register more alerts right now." });
        return;
      }
      res.json({ expires: row.expires_at });
    },
  );
}

export async function notifyWicket(pool: Database, push: Push, ball: Ball) {
  if (!ball.wicket || ball.matchId !== "demo") return;
  await pool.query("DELETE FROM wicket_alerts WHERE expires_at<=now()");
  // Claim before I/O. A failed send also consumes the cooldown.
  const { rows } = await pool.query<Row>(
    `UPDATE wicket_alerts SET last_seq=$1,last_sent=now()
 WHERE last_seq<$1 AND expires_at>now() AND (last_sent IS NULL OR last_sent<=now()-interval '15 minutes')
 RETURNING endpoint,auth,p256dh,expires_at`,
    [ball.seq],
  );
  const payload = JSON.stringify({
    seq: ball.seq,
    body: `${ball.bowler} bowls ${ball.batter}. ${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets} after ${ball.score.overs} overs.`,
  });
  async function send() {
    while (rows.length && Date.now() - ball.recordedAt < 45000) {
      const row = rows.pop()!;
      if (row.expires_at.getTime() <= Date.now()) continue;
      const { endpoint, auth, p256dh } = row;
      try {
        await push.send({ endpoint, keys: { auth, p256dh } }, payload);
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410)
          await pool.query(
            "DELETE FROM wicket_alerts WHERE endpoint=$1 AND auth=$2",
            [endpoint, auth],
          );
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, send));
}
