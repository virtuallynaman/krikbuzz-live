import { expect, it } from "vitest";
import { samples, grade, percentile, prompt } from "../benchmark/cases.ts";
import { googleBudget, googleLimits, maxOutput } from "../benchmark/quota.ts";

it("paces every Google candidate below all three dashboard limits", () => {
  const bytes = Math.max(...samples.map((s) => Buffer.byteLength(prompt(s))));
  for (const [model, limit] of Object.entries(googleLimits)) {
    const { rpm, daily } = googleBudget(model, bytes);
    expect(rpm).toBeGreaterThan(0);
    expect(rpm).toBeLessThanOrEqual(limit.rpm * 0.8);
    expect(rpm * (bytes + 64 + maxOutput)).toBeLessThanOrEqual(limit.tpm * 0.8);
    expect(daily).toBe(limit.rpd * 0.8);
    expect(samples.length).toBeLessThan(daily);
  }
});
it("slows longer prompts and rejects unknown models", () => {
  const model = "gemma-4-31b-it";
  expect(googleBudget(model, 1200).rpm).toBeLessThan(
    googleBudget(model, 200).rpm,
  );
  expect(() => googleBudget(model, 20000)).toThrow();
  expect(() => googleBudget("unknown", 200)).toThrow();
});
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
