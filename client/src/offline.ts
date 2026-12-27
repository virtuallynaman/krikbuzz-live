import { gameLimit, type Ball } from "./feed.ts";
const key = "krikbuzz.demo.v1";

export function readScore(): Ball[] {
  try {
    const rows: Ball[] = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (
      Array.isArray(rows) &&
      rows.length <= gameLimit &&
      rows.every(
        (b, i) =>
          b.type === "ball" &&
          b.matchId === "demo" &&
          b.gameId === rows[0].gameId &&
          Number.isSafeInteger(b.seq) &&
          b.seq > 0 &&
          b.seq === rows[0].seq - i &&
          Number.isFinite(new Date(b.recordedAt).getTime()) &&
          typeof b.recordedAt === "number" &&
          Number.isFinite(b.score.runRate) &&
          Number.isInteger(b.score.legalBalls) &&
          b.score.legalBalls >= 0 &&
          b.score.legalBalls <= 30 &&
          Number.isInteger(b.over) &&
          b.over >= 1 &&
          b.over <= 5 &&
          [
            b.ball,
            b.runs,
            b.extras,
            b.batRuns,
            b.score.runs,
            b.score.wickets,
          ].every(Number.isInteger) &&
          [
            b.batter,
            b.bowler,
            b.battingTeam,
            b.score.overs,
            b.commentary ?? "",
          ].every((s) => typeof s === "string"),
      )
    )
      return rows;
  } catch {}
  return [];
}

export function saveScore(feed: Ball[]) {
  try {
    if (feed.length && feed[0].recordedAt >= (readScore()[0]?.recordedAt ?? 0))
      localStorage.setItem(key, JSON.stringify(feed.slice(0, gameLimit)));
  } catch {
    /* Storage can be disabled or full. Live updates still work. */
  }
}
