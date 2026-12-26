import { z } from "zod";
import type { Express } from "express";
import type { Database } from "../db/database.ts";
import type { Ball } from "../db/matches.ts";
import type { Infer } from "./provider.ts";

function best(totals: Map<string, number>) {
  return [...totals].sort((a, b) => b[1] - a[1])[0];
}
function count(n: number, word: string) {
  return n + " " + word + (n === 1 ? "" : "s");
}
export function inningsFacts(balls: Ball[]) {
  const last = balls.at(-1);
  if (!last?.inningsEnded || last.over < 1) throw Error("Incomplete innings");
  const batting = new Map<string, number>();
  const bowling = new Map<string, number>();
  const overs = new Map<string, number>();
  let boundaries = 0,
    dots = 0,
    extras = 0;
  for (const b of balls) {
    batting.set(b.batter, (batting.get(b.batter) ?? 0) + b.batRuns);
    bowling.set(b.bowler, (bowling.get(b.bowler) ?? 0) + Number(b.wicket));
    overs.set(String(b.over), (overs.get(String(b.over)) ?? 0) + b.runs);
    if (b.batRuns === 4 || b.batRuns === 6) boundaries++;
    if (!b.runs) dots++;
    extras += b.extras;
  }
  const [batter, runs] = best(batting);
  const [bowler, wickets] = best(bowling);
  const [over, total] = best(overs);
  const { score, battingTeam: team, result } = last;
  const line = `${team} ${score.runs}/${score.wickets} in ${score.overs} overs`;
  const outcome =
    result === "tie"
      ? "Scores level"
      : result === "chased"
        ? "Target reached"
        : result === "defended"
          ? "Chase fell short"
          : `Target set at ${score.runs + 1}`;
  const options = [
    `${batter} scored ${count(runs, "run")} off the bat.`,
    `Over ${over} brought ${count(total, "run")}.`,
    wickets
      ? `${bowler} took ${count(wickets, "wicket")}.`
      : "The openers finished unbeaten.",
  ];
  if (boundaries)
    options.push(
      `${boundaries === 1 ? "One boundary" : boundaries + " boundaries"} off the bat.`,
    );
  if (extras) options.push(`Extras added ${count(extras, "run")}.`);
  if (dots)
    options.push(`${dots} of ${balls.length} deliveries yielded no runs.`);
  return {
    headlines: [line + " · " + outcome, outcome + " · " + line],
    options,
  };
}
type Facts = ReturnType<typeof inningsFacts>;
const selection = z.strictObject({
  headline: z.int().min(0).max(1),
  highlights: z.array(z.int().nonnegative()).length(3),
});
export function validateSelection(facts: Facts, value: unknown) {
  const parsed = selection.safeParse(value);
  if (!parsed.success) return;
  const { highlights } = parsed.data;
  if (
    new Set(highlights).size !== 3 ||
    highlights.some((i) => i >= facts.options.length)
  )
    return;
  return parsed.data;
}
export function summaryPrompt(facts: Facts) {
  return `Edit a cricket recap. Choose the most informative headline and three distinct highlights in order of importance. Use zero-based indexes into headlines and options. Return only JSON like {"headline":0,"highlights":[1,0,2]}. No prose.\n${JSON.stringify(facts)}`;
}

// The final committed delivery identifies one immutable innings. No model call holds a connection.
export async function summarize(
  pool: Database,
  infer: Infer | undefined,
  last: Ball,
) {
  if (!last.inningsEnded) return;
  const { matchId, gameId, innings, seq } = last;
  const { rows } = await pool.query<{ event: Ball }>(
    `SELECT event FROM balls
   WHERE match_id=$1 AND game_id=$2 AND innings=$3 ORDER BY seq`,
    [matchId, gameId, innings],
  );
  if (rows.at(-1)?.event.seq !== seq) return;
  const facts = inningsFacts(rows.map((r) => r.event));
  const claim = await pool.query(
    `INSERT INTO innings_summaries(match_id,seq,facts,source)
   VALUES($1,$2,$3,'pending') ON CONFLICT DO NOTHING`,
    [matchId, seq, facts],
  );
  if (!claim.rowCount) return;
  const cache = await pool.query(
    "SELECT selection FROM innings_summaries WHERE facts=$1 AND source='ai' LIMIT 1",
    [facts],
  );
  let choice = validateSelection(facts, cache.rows[0]?.selection);
  if (!choice && infer) {
    try {
      choice = validateSelection(
        facts,
        await infer("summary", summaryPrompt(facts)),
      );
    } catch {
      /* Keep the verified local recap. */
    }
  }
  await pool.query(
    "UPDATE innings_summaries SET selection=$3,source=$4 WHERE match_id=$1 AND seq=$2",
    [matchId, seq, choice ?? null, choice ? "ai" : "local"],
  );
}

export async function recoverSummary(pool: Database, infer?: Infer) {
  // One server. A crash after reserving inference must not launch another charge on restart.
  await pool.query(
    "UPDATE innings_summaries SET source='local' WHERE source='pending'",
  );
  const { rows } = await pool.query<{
    event: Ball;
  }>(`SELECT b.event FROM balls b JOIN matches m ON m.id=b.match_id
  WHERE m.id='demo' AND b.game_id BETWEEN m.game_id-1 AND m.game_id
  AND b.event @> '{"inningsEnded":true}' ORDER BY b.game_id DESC,b.innings DESC LIMIT 1`);
  if (rows[0]) await summarize(pool, infer, rows[0].event);
}

export function registerSummary(app: Express, pool: Database) {
  app.get("/api/matches/demo/summary", async (_req, res) => {
    const { rows } = await pool.query<{
      event: Ball;
      facts: Facts;
      selection: unknown;
      source: string;
    }>(`SELECT b.event,s.facts,s.selection,s.source FROM innings_summaries s
   JOIN balls b USING(match_id,seq) WHERE s.match_id='demo' ORDER BY s.seq DESC LIMIT 1`);
    if (!rows.length) return res.json({ summary: null });
    const { event, facts, selection, source } = rows[0];
    const verified =
      source === "ai" ? validateSelection(facts, selection) : undefined;
    const picks = verified ?? { headline: 0, highlights: [0, 1, 2] };
    res.json({
      summary: {
        gameId: event.gameId,
        innings: event.innings,
        seq: event.seq,
        headline: facts.headlines[picks.headline],
        highlights: picks.highlights.map((i) => facts.options[i]),
        ai: !!verified,
        pending: source === "pending",
      },
    });
  });
}
