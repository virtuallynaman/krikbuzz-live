// Free project dashboard, Dec 22. Keep at least 20% headroom per limit.
const flashLite = { rpm: 15, tpm: 250_000, rpd: 500 };
const gemma = { rpm: 30, tpm: 16_000, rpd: 14_400 };
export const googleLimits: Record<string, typeof gemma> = {
  "gemma-4-26b-a4b-it": gemma,
  "gemma-4-31b-it": gemma,
  "gemini-3.5-flash-lite": flashLite,
  "gemini-3.1-flash-lite": flashLite,
};

export const maxOutput = 256;

export function googleBudget(model: string, promptBytes: number) {
  const limits = googleLimits[model];
  if (!Object.hasOwn(googleLimits, model)) throw Error("Unknown model");
  // Reserve one token per UTF-8 byte plus message overhead and the output cap.
  const tokens = promptBytes + 64 + maxOutput;
  const rpm = Math.floor(0.8 * Math.min(limits.rpm, limits.tpm / tokens));
  if (rpm < 1) throw Error("Prompt exceeds token budget");
  return { rpm, daily: Math.floor(limits.rpd * 0.8) };
}
