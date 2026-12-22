import type { PoolClient } from "pg";
import { z } from "zod";
import {
  buckets,
  points,
  nextOver,
  type Bucket,
} from "../cricket/predictions.ts";
import { oversPerInnings } from "../cricket/score.ts";
import type { Ball } from "./matches.ts";
import { transaction, type Database } from "./database.ts";

export const predictionSchema = z.strictObject({
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(oversPerInnings),
  bucket: z.enum(buckets),
});
export type Prediction = z.infer<typeof predictionSchema> & {
  gameId: number;
  points: number | null;
  overRuns: number | null;
  voided: boolean;
};

const fields =
  'game_id AS "gameId",innings,over_number AS "over",bucket,points,over_runs AS "overRuns",voided';

export function predict(
  pool: Database,
  matchId: string,
  userId: string,
  input: z.infer<typeof predictionSchema>,
  game?: string,
) {
  return transaction(pool, async (client) => {
    const {
      rows: [match],
    } = await client.query(
      "SELECT last_seq FROM matches WHERE id=$1 FOR UPDATE",
      [matchId],
    );
    if (!match) return { status: 404, error: "Unknown match." } as const;
    const {
      rows: [last],
    } = await client.query<{ event: Ball }>(
      "SELECT event FROM balls WHERE match_id=$1 AND seq=$2",
      [matchId, match.last_seq],
    );
    const target = nextOver(last?.event ?? null);
    if (
      (game !== undefined && String(target.gameId) !== game) ||
      target.innings !== input.innings ||
      target.over !== input.over
    ) {
      return {
        status: 409,
        error: "That over is not open for predictions.",
      } as const;
    }
    const {
      rows: [prediction],
    } = await client.query<Prediction>(
      `INSERT INTO predictions(match_id,game_id,innings,over_number,user_id,bucket)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING ${fields}`,
      [matchId, target.gameId, input.innings, input.over, userId, input.bucket],
    );
    if (!prediction)
      return { status: 409, error: "Prediction already submitted." } as const;
    return { status: 201, prediction } as const;
  });
}

export async function myPredictions(
  pool: Database,
  matchId: string,
  userId: string,
) {
  return (
    await pool.query<Prediction>(
      `SELECT ${fields} FROM predictions
 WHERE match_id=$1 AND user_id=$2 AND game_id >= (SELECT coalesce(game_id,1) FROM matches WHERE id=$1)
 ORDER BY game_id,innings,over_number`,
      [matchId, userId],
    )
  ).rows;
}

// The final delivery is already visible inside this transaction. Sum team runs
// across every delivery, including extras and repeated ball numbers.
export async function settle(client: PoolClient, ball: Ball) {
  if (!ball.overComplete && !ball.inningsEnded) return;
  const key = [ball.matchId, ball.gameId, ball.innings, ball.over];
  const {
    rows: [{ runs }],
  } = await client.query<{ runs: number }>(
    `SELECT sum((event->>'runs')::integer)::integer AS runs FROM balls
 WHERE match_id=$1 AND game_id=$2 AND innings=$3 AND (event->>'over')::integer=$4`,
    key,
  );
  const awards = Object.fromEntries(
    buckets.map((bucket: Bucket) => [bucket, points(bucket, runs)]),
  );
  await client.query(
    `UPDATE predictions SET points=($5::jsonb->>bucket)::smallint,over_runs=$6
 WHERE match_id=$1 AND game_id=$2 AND innings=$3 AND over_number=$4 AND points IS NULL AND NOT voided`,
    [...key, awards, runs],
  );
  if (ball.inningsEnded) {
    await client.query(
      `UPDATE predictions SET voided=true
   WHERE match_id=$1 AND game_id=$2 AND innings=$3 AND over_number>$4 AND points IS NULL`,
      key,
    );
  }
}

export type Board = {
  gameId: number;
  throughSeq: number;
  leaderboard: { userId: string; name: string; points: number }[];
};
export async function leaderboard(
  pool: Database,
  id: string,
): Promise<Board | undefined> {
  const { rows } = await pool.query<Board>(
    `SELECT coalesce(m.game_id,1) AS "gameId",m.last_seq AS "throughSeq",
 coalesce((SELECT jsonb_agg(r ORDER BY r.points DESC,r.name,r."userId") FROM (
 SELECT u.id AS "userId",u.name,sum(p.points)::integer AS points
 FROM predictions p JOIN users u ON u.id=p.user_id
 WHERE p.match_id=m.id AND p.game_id=m.game_id AND p.points IS NOT NULL
 GROUP BY u.id) r),'[]'::jsonb) AS leaderboard
 FROM matches m WHERE m.id=$1`,
    [id],
  );
  return rows[0];
}
