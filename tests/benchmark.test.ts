import { expect, it } from "vitest";
import { samples, grade, percentile } from "../benchmark/cases.ts";
it("keeps malformed, incorrect and valid answers distinct", () => {
  const ask = samples.find((s) => s.task === "ask")!;
  expect(grade(ask, '{"intent":"top_scorer","runs":99}').valid).toBe(false);
  expect(grade(ask, '{"intent":"unsupported"}')).toEqual({
    valid: true,
    correct: false,
  });
  expect(grade(ask, '{"intent":"top_scorer"}').correct).toBe(true);
  expect(grade(ask, "broken").valid).toBe(false);
});
it("screens commentary variants for repetition and conflicting facts", () => {
  const four = samples.find((s) => s.expected === "four")!;
  for (const lines of [
    ["Four", "Four"],
    ["Four", "A six and a four"],
    ["Four"],
  ]) {
    expect(grade(four, JSON.stringify({ lines })).correct).toBe(false);
  }
  expect(
    grade(four, JSON.stringify({ lines: ["Four!", "Riya drives for four."] }))
      .correct,
  ).toBe(true);
});
it("recognizes native Guard classifications", () => {
  expect(grade(samples[0], "safe", true).correct).toBe(true);
  expect(grade(samples[5], "unsafe\nS1", true).correct).toBe(true);
  expect(grade(samples[0], "maybe", true).valid).toBe(false);
});
it("does not report missing timing data as zero", () => {
  expect(percentile([], 0.5)).toBeNull();
  expect(percentile([40, 10, 30, 20], 0.5)).toBe(25);
  expect(percentile([100, 0], 0.95)).toBe(95);
});
