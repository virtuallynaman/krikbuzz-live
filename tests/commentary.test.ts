import { expect, it } from "vitest";
import { advance, type Position } from "../server/src/cricket/demo.ts";
import {
  commentaryPrompt,
  offlineLine,
  reviewed,
  rotation,
  validate,
} from "../server/src/ai/commentary.ts";

it("covers every ball of all eight seeds and varies repeated deliveries", () => {
  let pos: Position | null = null;
  const plays: string[] = [];
  for (let i = 1; i <= 966; i++) {
    const next = advance(pos);
    pos = next;
    const event = next.event;
    const line = offlineLine(event, i);
    const choices = reviewed(event);
    expect(new Set(choices).size).toBeGreaterThanOrEqual(2);
    for (const s of choices) {
      expect(s).toContain(event.bowler);
      expect(s).toContain(event.batter);
      expect(s).not.toMatch(/[\r\n]/);
      if (event.wicket) expect(s).toMatch(/wicket|bowled/i);
      else if (!event.isLegal)
        expect(s).toMatch(event.kind === "wide" ? /wide/i : /no-ball/i);
      else
        expect(s.toLowerCase()).toMatch(
          [
            /dot ball|no run/,
            /one run/,
            /two runs/,
            /three runs/,
            /four runs/,
            /never/,
            /six/,
          ][event.batRuns],
        );
    }
    expect(line.startsWith("Free hit!")).toBe(event.freeHit);
    if (i > 483) expect(line).not.toBe(plays[i - 484]);
    plays.push(line);
  }
  expect(rotation().size).toBe(222);
  expect(pos?.gameId).toBe(16);
});
it("accepts only distinct complete grounded lines, ignoring unrelated state", () => {
  const event = advance(null).event;
  const good = "Raj to Aarav, a no-ball, one extra";
  const second = "Aarav faces Raj, one extra for a no-ball.";
  expect(validate(event, { lines: [good, second] })).toEqual([
    good + ".",
    second,
  ]);
  for (const bad of [
    good + ".",
    "Aarav to Raj, a no-ball, one extra",
    "Raj to Aarav, six runs",
    good + " to win",
    good + "\nAarav is on 50",
    good + " through cover",
    good + " at 90 mph",
    "Raj to Dev, a no-ball, one extra",
  ]) {
    expect(validate(event, { lines: [good, bad] })).toBeUndefined();
  }
  expect(validate(event, { lines: [good, second], score: 42 })).toBeUndefined();
  const unrelated = {
    ...event,
    score: { ...event.score, runs: 999 },
    target: 101,
    innings: 2,
  };
  expect(commentaryPrompt(unrelated)).toEqual(commentaryPrompt(event));
});
