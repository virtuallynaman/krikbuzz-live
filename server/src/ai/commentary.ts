import { z } from "zod";
import { advance, type Position } from "../cricket/demo.ts";
import type { Database } from "../db/database.ts";
import { model, type Infer } from "./provider.ts";

type Delivery = Pick<
  ReturnType<typeof advance>["event"],
  "bowler" | "batter" | "batRuns" | "kind" | "freeHit"
>;
export type SelectLine = (event: Delivery, seq: number) => string;

const version = model + "/v1";
function key({ bowler, batter, kind, batRuns, freeHit }: Delivery) {
  return JSON.stringify([bowler, batter, kind, batRuns, freeHit]);
}

// Reviewed Gemma lines from the ten demo outcomes. Player names are slots.
// Extra runs belong to the team, including when the batter also scores.
export function reviewed({ bowler: p, batter: b, kind, batRuns: n }: Delivery) {
  switch (kind) {
    case "wide":
      return [
        `${p} bowls a wide to ${b}, one extra.`,
        `Wide from ${p} to ${b}. One extra.`,
      ];
    case "noBall":
      return n === 0
        ? [
            `${b} faces ${p}. No-ball, one extra.`,
            `No-ball from ${p} to ${b}. One extra.`,
          ]
        : [
            `No-ball from ${p}, one extra and ${n} off ${b}’s bat.`,
            `${p} bowls a no-ball. ${b} adds ${n} to the extra.`,
          ];
    case "bowled":
      return [`Wicket! ${p} bowls ${b}.`, `${b} is bowled by ${p}!`];
  }
  switch (n) {
    case 0:
      return [
        `${p} bowls ${b} a dot ball.`,
        `Dot ball for ${p} against ${b}.`,
        `${p} delivers a dot ball to ${b}.`,
        `${b} faces ${p}. No run.`,
      ];
    case 1:
      return [
        `${p} bowls, ${b} takes one run.`,
        `${b} scores one run off ${p}.`,
        `One run for ${b} against ${p}.`,
        `${p} delivers, ${b} gets one run.`,
      ];
    case 2:
      return [
        `${b} gets two runs off ${p}.`,
        `${p} delivers, ${b} collects two runs.`,
      ];
    case 3:
      return [
        `${p} bowls, ${b} takes three runs.`,
        `Three runs for ${b} against ${p}.`,
      ];
    case 4:
      return [
        `${b} hits four runs off ${p}.`,
        `Four runs for ${b} against ${p}.`,
      ];
    case 6:
      return [`${b} hits ${p} for six!`, `${p} concedes six runs to ${b}.`];
  }
}

function render(event: Delivery, seq: number, lines: string[]) {
  return (event.freeHit ? "Free hit! " : "") + lines[seq % lines.length];
}
export const offlineLine: SelectLine = (event, seq) =>
  render(event, seq, reviewed(event));

// Constrain generation to complete, interchangeable cricket clauses. Checking
// the whole line excludes new facts, reversed roles and invented shots.
function clauses({ batter: b, bowler: p, kind, batRuns: n }: Delivery) {
  const endings = {
    wide: ["a wide, one extra", "one extra for a wide"],
    noBall:
      n === 0
        ? ["a no-ball, one extra", "one extra for a no-ball"]
        : [`a no-ball and ${n} off the bat`, `${n} off the bat plus a no-ball`],
    bowled: ["bowled!", "out bowled!", "the stumps are hit! Bowled!"],
    legal: {
      0: ["a dot ball", "no run", "nothing off that one"],
      1: ["a single", "one run", "one off the bat"],
      2: ["two runs", "a couple", "two off the bat"],
      3: ["three runs", "three off the bat", "they take three"],
      4: ["four runs", "four off the bat", "that’s four!"],
      6: ["six runs", "six off the bat", "that’s six!"],
    }[n],
  }[kind];
  return {
    openings: [`${p} to ${b}`, `${b} faces ${p}`, `${p} bowls to ${b}`],
    endings,
  };
}
export function commentaryPrompt(event: Delivery) {
  const { openings, endings } = clauses(event);
  return (
    'Write two different short cricket commentary lines for this delivery. Join an opening and an ending verbatim with ", " for each line. No other words. Return only {"lines":["...","..."]}.\n' +
    JSON.stringify({ openings, endings })
  );
}
const pair = z.strictObject({ lines: z.array(z.string().trim()).length(2) });
export function validate(event: Delivery, result: unknown) {
  const parsed = pair.safeParse(result);
  if (!parsed.success) return;
  const { openings, endings } = clauses(event);
  const allowed = new Set(
    openings.flatMap((a) => endings.map((b) => a + ", " + b)),
  );
  const lines = parsed.data.lines.map((s) => s.replace(/\.$/, ""));
  if (new Set(lines).size !== 2 || !lines.every((s) => allowed.has(s))) return;
  return lines.map((s) => (s.endsWith("!") ? s : s + "."));
}

export function rotation() {
  const deliveries = new Map<string, Delivery>();
  let position: Position | null = null;
  while (true) {
    const next = advance(position);
    position = next;
    deliveries.set(key(next.event), next.event);
    if (next.gameId === 8 && next.event.gameEnded) break;
  }
  return deliveries;
}
export class Commentary {
  private cache = new Map<string, string[]>();
  private pending = new Map<string, Delivery>();
  select: SelectLine = (event, seq) =>
    render(event, seq, this.cache.get(key(event)) ?? reviewed(event));

  async load(pool: Database) {
    const schedule = rotation();
    const seeds = Array.from(schedule, ([facts, event]) => ({
      facts,
      reviewed: reviewed(event),
    }));
    await pool.query(
      `INSERT INTO commentary(version,facts,reviewed)
   SELECT $1,facts,reviewed FROM jsonb_to_recordset($2::jsonb) AS r(facts text, reviewed text[])
   ON CONFLICT DO NOTHING`,
      [version, JSON.stringify(seeds)],
    );
    const { rows } = await pool.query(
      "SELECT facts,reviewed,generated FROM commentary WHERE version=$1",
      [version],
    );
    // Heap order changes after updates. Refill in the order deliveries
    // first occur, including when replacing a rejected cache entry.
    const byFacts = new Map(rows.map((row) => [row.facts, row]));
    this.pending.clear();
    for (const [facts, event] of schedule) {
      const row = byFacts.get(facts);
      const base = reviewed(event);
      const extra = validate(event, { lines: row?.generated });
      if (!extra) this.pending.set(facts, event);
      const verified =
        JSON.stringify(base) === JSON.stringify(row?.reviewed)
          ? row.reviewed
          : base;
      this.cache.set(facts, [...verified, ...(extra ?? [])]);
    }
  }

  async refill(pool: Database, infer: Infer) {
    const entry = this.pending.entries().next().value;
    if (!entry) return false;
    const [facts, event] = entry;
    const result = await infer("commentary", commentaryPrompt(event));
    const lines = validate(event, result);
    if (!lines) {
      // Keep serving the reviewed pair. Revisit rejected candidates on restart.
      this.pending.delete(facts);
      return true;
    }
    await pool.query(
      "UPDATE commentary SET generated=$3 WHERE version=$1 AND facts=$2",
      [version, facts, lines],
    );
    this.cache.set(facts, [...reviewed(event), ...lines]);
    this.pending.delete(facts);
    return true;
  }
}

export function startRefill(bank: Commentary, pool: Database, infer: Infer) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function work() {
    if (stopped) return;
    let delay = 3000;
    try {
      if (!(await bank.refill(pool, infer))) return;
    } catch {
      delay = 60000;
    }
    if (!stopped) timer = setTimeout(work, delay);
  }
  void work();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
