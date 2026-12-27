import { offlineLine, type SelectLine } from "../ai/commentary.ts";
import { settle } from "./predictions.ts";
import { advance, type Position } from "../cricket/demo.ts";
import { teams, oversPerInnings } from "../cricket/score.ts";
import { transaction, type Database } from "./database.ts";

export type Ball = ReturnType<typeof advance>["event"] & {
  type: "ball";
  matchId: string;
  seq: number;
  gameId: number;
  recordedAt: number;
  commentary?: string; // Absent on pre-Phase 4 events.
};

export async function recordBall(
  pool: Database,
  select: SelectLine = offlineLine,
): Promise<Ball> {
  return transaction(pool, async (client) => {
    const {
      rows: [match],
    } = await client.query<{
      last_seq: number;
      game_id: number | null;
      innings: number | null;
    }>("SELECT last_seq,game_id,innings FROM matches WHERE id=$1 FOR UPDATE", [
      "demo",
    ]);
    // Read the innings after acquiring the lock so concurrent writers see the last commit.
    let previous: Position | null = null;
    if (match.game_id !== null) {
      const {
        rows: [row],
      } = await client.query(
        "SELECT state FROM innings WHERE match_id=$1 AND game_id=$2 AND number=$3",
        ["demo", match.game_id, match.innings],
      );
      previous = { gameId: match.game_id, state: row.state };
    }
    const { gameId, event, state } = advance(previous);
    const seq = match.last_seq + 1;
    if (gameId !== match.game_id) {
      await client.query("INSERT INTO games(match_id,game_id) VALUES ($1,$2)", [
        "demo",
        gameId,
      ]);
    }
    await client.query(
      `INSERT INTO innings(match_id,game_id,number,state) VALUES ($1,$2,$3,$4)
  ON CONFLICT (match_id,game_id,number) DO UPDATE SET state=EXCLUDED.state`,
      ["demo", gameId, event.innings, state],
    );
    if (event.gameEnded) {
      await client.query(
        "UPDATE games SET ended_at=now(),result=$3 WHERE match_id=$1 AND game_id=$2",
        ["demo", gameId, event.result],
      );
    }
    await client.query(
      "UPDATE matches SET last_seq=$2,game_id=$3,innings=$4 WHERE id=$1",
      ["demo", seq, gameId, event.innings],
    );
    const ball: Ball = {
      type: "ball",
      matchId: "demo",
      seq,
      gameId,
      commentary: select(event, seq),
      recordedAt: Date.now(),
      ...event,
    };
    await client.query(
      "INSERT INTO balls(match_id,seq,event) VALUES ($1,$2,$3)",
      ["demo", seq, ball],
    );
    await settle(client, ball);
    return ball;
  });
}

export async function listMatches(pool: Database, includeStart = false) {
  // Read both replay boundaries in one snapshot, even during a game change.
  const start = includeStart
    ? `, (SELECT min(seq) FROM balls WHERE match_id=m.id AND game_id=m.game_id AND innings=1) AS "gameStartSeq"`
    : "";
  const { rows } =
    await pool.query(`SELECT m.id,m.last_seq AS "lastSeq", b.event AS "lastBall"${start}
 FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.last_seq ORDER BY m.id`);
  return rows.map((row) => ({
    ...row,
    teams: teams.map((team) => team.name),
    oversPerInnings,
  }));
}
export async function boundary(
  pool: Database,
  id: string,
): Promise<number | undefined> {
  const result = await pool.query("SELECT last_seq FROM matches WHERE id=$1", [
    id,
  ]);
  return result.rows[0]?.last_seq;
}

// Each query releases its connection before a slow consumer drains the page.
export async function* history(
  pool: Database,
  id: string,
  since: number,
  through: number,
) {
  let cursor = since;
  while (cursor < through) {
    const { rows } = await pool.query<{ event: Ball }>(
      `SELECT event FROM balls
 WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq LIMIT 256`,
      [id, cursor, through],
    );
    if (!rows.length) throw Error("Missing delivery");
    for (const { event } of rows) {
      if (event.seq !== cursor + 1) throw Error("Non-contiguous history");
      cursor = event.seq;
      yield event;
    }
  }
}
