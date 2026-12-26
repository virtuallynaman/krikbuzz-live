import type { Database } from "../db/database.ts";

const budgets = { chat: 4000, ask: 2500, commentary: 1500 };
type Task = keyof typeof budgets | "summary";
export type Infer = (task: Task, prompt: string) => Promise<unknown>;
export const model = "@cf/google/gemma-4-26b-a4b-it";

export function cloudflare(env: NodeJS.ProcessEnv) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  if (
    !account ||
    !/^[a-f0-9]{32}$/i.test(account) ||
    !token ||
    env.CLOUDFLARE_FREE_CONFIRMED !== "true"
  )
    return;
  return { account, token };
}

function cost(input: number, output: number) {
  return Math.ceil((input * 9091 + output * 27273) / 1000);
}

// Reserve before fetch, including concurrent calls. A crash, timeout or missing
// usage leaves the conservative reservation charged until midnight UTC.
async function reserve(pool: Database, task: Task, amount: number) {
  // Summaries and commentary share the original background allowance.
  if (task === "summary") task = "commentary";
  const cap = budgets[task] * 1000;
  if (amount > cap) throw Error("AI budget exceeded");
  const {
    rows: [row],
  } = await pool.query<{ day: string }>(
    `
    INSERT INTO ai_usage(day,task,attempts,millineurons)
    VALUES ((now() AT TIME ZONE 'UTC')::date,$1,1,$2)
    ON CONFLICT (day,task) DO UPDATE
    SET attempts=ai_usage.attempts+1, millineurons=ai_usage.millineurons+$2
    WHERE ai_usage.millineurons+$2 <= $3 RETURNING day::text`,
    [task, amount, cap],
  );
  if (!row) throw Error("AI budget exceeded");
  return async (input: number, output: number) => {
    if (
      !Number.isSafeInteger(input) ||
      input <= 0 ||
      !Number.isSafeInteger(output) ||
      output < 0
    )
      return;
    await pool.query(
      "UPDATE ai_usage SET millineurons=millineurons+$3 WHERE day=$1 AND task=$2",
      [row.day, task, cost(input, output) - amount],
    );
  };
}

export function createInference(
  pool: Database,
  config: ReturnType<typeof cloudflare>,
  send = fetch,
): Infer {
  let active = 0;
  let pausedUntil = 0;
  let calls: number[] = [];
  return async (task, prompt) => {
    const now = Date.now();
    calls = calls.filter((t) => t > now - 60000);
    if (!config || now < pausedUntil || active >= 6 || calls.length >= 120)
      throw Error("AI unavailable");
    active++;
    calls.push(now);
    try {
      const background = task === "commentary" || task === "summary";
      const tokens = background ? 96 : 32;
      const reconcile = await reserve(
        pool,
        task,
        cost(Buffer.byteLength(prompt) + 128, tokens),
      );
      const response = await send(
        "https://api.cloudflare.com/client/v4/accounts/" +
          config.account +
          "/ai/run/" +
          model,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(background ? 10000 : 6000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + config.token,
          },
          body: JSON.stringify({
            messages: [{ role: "user", content: prompt }],
            max_completion_tokens: tokens,
            chat_template_kwargs: { enable_thinking: false },
          }),
        },
      );
      if (!response.ok) {
        if (
          response.status === 429 ||
          response.status === 401 ||
          response.status === 403
        ) {
          const seconds = Number(response.headers.get("retry-after"));
          pausedUntil =
            Date.now() +
            1000 * Math.max(60, Number.isFinite(seconds) ? seconds : 0);
        }
        throw Error("AI request failed");
      }
      const { success, result } = await response.json();
      if (success === false || !result) throw Error("Invalid AI response");
      await reconcile(
        result.usage?.prompt_tokens,
        result.usage?.completion_tokens,
      );
      const text = result.response ?? result.choices?.[0]?.message?.content;
      if (typeof text !== "string") throw Error("Missing AI response");
      return JSON.parse(text);
    } finally {
      active--;
    }
  };
}
