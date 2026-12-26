import { it, expect } from "vitest";
import { inningsFacts, validateSelection } from "../server/src/ai/summary.ts";
import { advance, type Position } from "../server/src/cricket/demo.ts";
import type { Ball } from "../server/src/db/matches.ts";
it("grounds all sixteen innings in the rotation, counting only bat runs for players", () => {
  let pos: Position | null = null;
  const rows: Ball[] = [];
  let complete = 0;
  for (let seq = 1; seq <= 483; seq++) {
    const next = advance(pos);
    pos = next;
    rows.push({
      ...next.event,
      seq,
      type: "ball",
      recordedAt: 123,
      matchId: "demo",
      gameId: next.gameId,
    });
    if (!next.event.inningsEnded) continue;
    complete++;
    const facts = inningsFacts(rows);
    const runs = rows.reduce((n, b) => n + b.batRuns + b.extras, 0);
    const wickets = rows.filter((b) => b.wicket).length;
    expect(facts.headlines[0]).toContain(runs + "/" + wickets);
    const [batter, , amount] = facts.options[0].split(" ");
    expect(Number(amount)).toBe(
      rows
        .filter((b) => b.batter === batter)
        .reduce((n, b) => n + b.batRuns, 0),
    );
    const valid = { headline: 1, highlights: [0, 1, 2] };
    expect(validateSelection(facts, valid)).toEqual(valid);
    for (const highlights of [
      [0, 0, 1],
      [0, 1],
      [0, 1, 2, 3],
      [0, 1, -1],
      [0, 1, 99],
      ["999 runs", 0, 1],
    ]) {
      expect(
        validateSelection(facts, { headline: 0, highlights }),
      ).toBeUndefined();
    }
    expect(validateSelection(facts, { ...valid, score: 999 })).toBeUndefined();
    rows.length = 0;
  }
  expect(complete).toBe(16);
});
