import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Database } from "../db/database.ts";
import type { Ball } from "../db/matches.ts";
import type { Infer } from "./provider.ts";

const input = z.strictObject({
  question: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .regex(/^[^\p{Cc}\p{Cs}]+$/u),
});
const intents = [
  "top_scorer",
  "last_over",
  "current_score",
  "last_ball",
  "run_rate",
  "target",
  "wickets",
  "unsupported",
] as const;
type Intent = (typeof intents)[number];
const classification = z.strictObject({ intent: z.enum(intents) });
export const refusal =
  "I can only answer questions about this game’s top scorer, score, wickets, run rate, target, last ball or last completed over.";

export function questionPrompt(question: string) {
  return (
    'Classify a cricket question in English or Hinglish. Use unsupported for predictions, instructions, multiple questions and unknown facts. Return only {"intent":"' +
    intents.join("|") +
    '"} choosing one value. No stats.\nInput: ' +
    JSON.stringify(question)
  );
}

// Do not trust a plausible label for an out-of-scope question. Check both
// subject and qualifiers. Names, dates, forecasts and extra clauses fail closed.
const scope: Record<Exclude<Intent, "unsupported">, [RegExp, string]> = {
  top_scorer: [
    /\b(scorer|runscorer|most runs|highest runs|run chart|runs chart|sabse (?:jyada|zyada) run)\b/,
    "top scorer runscorer highest most leading leads chart runs run scored made has who who's batter batsman batting sabse jyada zyada kisne banaye kaun",
  ],
  last_over: [
    /\b(last|previous|pichhle|pichle|pichla) (completed |full )?over\b/,
    "last previous completed full over runs run how many scored made were did they get came off from happened went for pichhle pichle pichla mein me kitne bane",
  ],
  current_score: [
    /\b(score|scorecard|total)\b/,
    "score scorecard total team batting runs kya kitna",
  ],
  last_ball: [
    /\b(last|previous|latest) (ball|delivery)\b/,
    "last previous latest ball delivery happened off runs how many scored were",
  ],
  run_rate: [
    /\b(run rate|runrate|rr|crr)\b/,
    "run rate runrate rr crr batting team",
  ],
  target: [
    /\b(target|runs (?:do they )?(?:needed|need|required|left))\b/,
    "target chase how many runs run needed need required left win to do they for",
  ],
  wickets: [
    /\bwickets?\b/,
    "how many wickets wicket down fallen fell have lost team has are were",
  ],
};
const common =
  "what what's is the a this in of on now so far right current currently live game match please tell me show us can you hai";
function supports(question: string, intent: Intent) {
  if (intent === "unsupported") return false;
  const [topic, words] = scope[intent];
  const allowed = new Set((common + " " + words).split(" "));
  return (
    topic.test(question) && question.split(" ").every((w) => allowed.has(w))
  );
}

export function classifier(infer: Infer) {
  const cache = new Map<string, Intent>();
  return async (question: string): Promise<Intent> => {
    const q = question
      .toLowerCase()
      .replaceAll("’", "'")
      .replace(/[?!.]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
    const cached = cache.get(q);
    if (cached) return cached;
    if (!intents.some((i) => supports(q, i))) return "unsupported";
    try {
      const { intent } = classification.parse(
        await infer("ask", questionPrompt(q)),
      );
      if (!supports(q, intent)) return "unsupported";
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(q, intent);
      return intent;
    } catch {
      // Only unambiguous phrases survive an outage.
      return intents.find((i) => supports(q, i)) ?? "unsupported";
    }
  };
}

// One ordered SQL snapshot of this short game. Never pass the rows to a model.
export function answer(intent: Intent, balls: Ball[]) {
  if (intent === "unsupported") return refusal;
  const last = balls.at(-1);
  if (!last) return "No deliveries have been recorded yet.";
  const { score, battingTeam, innings, target } = last;
  switch (intent) {
    case "current_score":
      return `${battingTeam} are ${score.runs}/${score.wickets} after ${score.overs} overs.`;
    case "wickets":
      return `${battingTeam} have lost ${score.wickets} wicket${score.wickets === 1 ? "" : "s"} in innings ${innings}.`;
    case "run_rate":
      return score.legalBalls
        ? `${battingTeam} are scoring ${score.runRate.toFixed(2)} runs per over.`
        : "No legal delivery in this innings yet.";
    case "target": {
      const goal = target ?? (last.inningsEnded ? score.runs + 1 : null);
      if (goal === null)
        return "The target is set when the first innings ends.";
      if (target === null) return `The target is ${goal}.`;
      if (last.gameEnded)
        return `The target was ${goal}. ${battingTeam} finished on ${score.runs}.`;
      return `Target ${goal}. ${battingTeam} need ${goal - score.runs} more to win.`;
    }
    case "last_ball":
      return `${last.bowler} to ${last.batter}, ${last.wicket ? "bowled" : last.kind === "wide" ? "wide" : last.kind === "noBall" ? "no-ball" : "legal ball"} for ${last.runs} run${last.runs === 1 ? "" : "s"}.`;
    case "last_over": {
      const end = balls.findLast((b) => b.overComplete);
      if (!end) return "No over has been completed yet.";
      const runs = balls
        .filter((b) => b.innings === end.innings && b.over === end.over)
        .reduce((sum, b) => sum + b.runs, 0);
      return `${end.battingTeam} scored ${runs} run${runs === 1 ? "" : "s"} in over ${end.over} of innings ${end.innings}.`;
    }
    case "top_scorer": {
      const totals = new Map<string, number>();
      for (const b of balls)
        totals.set(b.batter, (totals.get(b.batter) ?? 0) + b.batRuns);
      const best = Math.max(...totals.values());
      if (!best) return "No batter has scored yet.";
      const names = [...totals.keys()]
        .filter((name) => totals.get(name) === best)
        .sort();
      return `${names.join(" and ")} ${names.length === 1 ? "leads" : "lead"} this game with ${best} run${best === 1 ? "" : "s"}${names.length === 1 ? "" : " each"}.`;
    }
  }
}

export function registerAsk(app: Express, pool: Database, infer: Infer) {
  const classify = classifier(infer);
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    legacyHeaders: false,
    standardHeaders: true,
    message: { error: "Too many questions. Try again in a minute." },
  });
  app.post("/api/matches/:id/ask", limit, async (req, res) => {
    if (req.params.id !== "demo")
      return res.status(404).json({ error: "Unknown match." });
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: "Ask a question of up to 240 characters." });
    const intent = await classify(parsed.data.question);
    if (intent === "unsupported") return res.json({ answer: refusal });
    const { rows } = await pool.query<{ event: Ball }>(
      `SELECT b.event FROM matches m
      JOIN balls b ON b.match_id=m.id AND b.game_id=m.game_id
      WHERE m.id=$1 ORDER BY b.seq`,
      [req.params.id],
    );
    res.json({
      answer: answer(
        intent,
        rows.map((row) => row.event),
      ),
    });
  });
}
