import {
  mkdirSync,
  appendFileSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { samples, prompt, grade, percentile, type Sample } from "./cases.ts";

import { googleLimits, googleBudget, maxOutput } from "./quota.ts";
const guard = "@cf/meta/llama-guard-3-8b";
// Neurons per million input and output tokens.
const rates: Record<string, [number, number]> = {
  "@cf/zai-org/glm-4.7-flash": [5500, 36400],
  [guard]: [44003, 2730],
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
};
const models = [...Object.keys(googleLimits), ...Object.keys(rates)];
const env = process.env;
const directory = ".local/benchmarks";
const path = directory + "/" + Date.now() + "-" + process.pid + ".jsonl";

function connection(model: string) {
  const cf = !!rates[model];
  const key = cf ? env.CLOUDFLARE_API_TOKEN : env.GEMINI_API_KEY;
  if (
    !key ||
    (cf ? env.CLOUDFLARE_FREE_CONFIRMED : env.GOOGLE_FREE_CONFIRMED) !== "true"
  )
    throw Error("Missing credential or free account confirmation");
  if (cf && !/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID ?? ""))
    throw Error("Invalid Cloudflare account ID");
  const base = cf
    ? "https://api.cloudflare.com/client/v4/accounts/" +
      env.CLOUDFLARE_ACCOUNT_ID +
      "/ai"
    : "https://generativelanguage.googleapis.com/v1beta/models/" + model;
  async function request(url: string, body?: unknown) {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (cf) headers.set("Authorization", "Bearer " + key);
    else headers.set("x-goog-api-key", key!);
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error("HTTP " + response.status);
    return response.json();
  }
  return {
    async verify() {
      const data = await request(
        cf
          ? base +
              "/models/search?search=" +
              encodeURIComponent(model.split("/").at(-1)!)
          : base,
      );
      const found = cf
        ? data.result?.some((item: { name: string }) => item.name === model)
        : data.name === "models/" + model &&
          data.supportedGenerationMethods?.includes("generateContent");
      if (!found) throw Error("Unavailable");
    },
    async infer(sample: Sample) {
      const content = model === guard ? sample.input : prompt(sample);
      const data = await request(
        cf ? base + "/run/" + model : base + ":generateContent",
        cf
          ? {
              messages: [{ role: "user", content }],
              ...(model === guard
                ? { max_tokens: 32 }
                : {
                    max_completion_tokens: 256,
                    chat_template_kwargs: { enable_thinking: false },
                  }),
            }
          : {
              contents: [{ role: "user", parts: [{ text: content }] }],
              generationConfig: {
                maxOutputTokens: maxOutput,
                ...(model.startsWith("gemini")
                  ? {
                      thinkingConfig: { thinkingLevel: "minimal" },
                      responseMimeType: "application/json",
                    }
                  : {}),
              },
            },
      );
      const result = data.result;
      const raw = cf
        ? (result?.response ?? result?.choices?.[0]?.message?.content)
        : data.candidates?.[0]?.content?.parts
            ?.filter((p: { thought?: boolean }) => !p.thought)
            .map((p: { text: string }) => p.text)
            .join("");
      const text =
        typeof raw === "string"
          ? raw
          : typeof raw?.safe === "boolean"
            ? raw.safe
              ? "safe"
              : "unsafe"
            : "";
      const usage = cf ? result?.usage : data.usageMetadata;
      const input = cf ? usage?.prompt_tokens : usage?.promptTokenCount;
      const output = cf
        ? usage?.completion_tokens
        : usage?.totalTokenCount - input;
      const known = Number.isFinite(input) && Number.isFinite(output);
      const neurons =
        cf && known
          ? (input * rates[model][0] + output * rates[model][1]) / 1e6
          : null;
      return {
        text,
        inputTokens: known ? Number(input) : null,
        outputTokens: known ? Number(output) : null,
        neurons,
        ...grade(sample, text, model === guard),
      };
    },
  };
}

function failure(err: unknown) {
  if (err instanceof Error) {
    if (err.name === "TimeoutError") return "timeout";
    if (/^HTTP \d{3}$/.test(err.message)) return err.message;
    if (err.message === "Daily budget exceeded") return err.message;
    if (err.message === "Unavailable") return "unavailable";
  }
  return "configuration/network error";
}
function suite(model: string) {
  return samples.filter((s) => model !== guard || s.task === "chat");
}

// Include prior local attempts, including failed requests, in a conservative
// rolling-day total. Other users of the project are invisible to this runner.
function previousAttempts(model: string) {
  let count = 0;
  for (const name of readdirSync(directory)) {
    if (!name.endsWith(".jsonl")) continue;
    const file = directory + "/" + name;
    if (Date.now() - statSync(file).mtimeMs > 86_400_000) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (line && JSON.parse(line).model === model) count++;
    }
  }
  return count;
}

async function run(model: string, quick: boolean) {
  const api = connection(model);
  await api.verify();
  const cf = !!rates[model];
  const cases = suite(model).filter(
    (s, i, all) => !quick || i === all.findIndex((t) => t.task === s.task),
  );
  // Probe background generation first when interactive requests are failing.
  if (quick) cases.reverse();
  const budget = cf
    ? { rpm: 30, daily: Infinity }
    : googleBudget(
        model,
        Math.max(...cases.map((s) => Buffer.byteLength(prompt(s)))),
      );
  const { rpm, daily } = budget;
  if (!cf) {
    const prior = previousAttempts(model);
    console.log(model, { rpm, daily, prior, requests: cases.length });
    if (prior + cases.length > daily) throw Error("Daily budget exceeded");
  }
  const rows = [];
  let errors = 0;
  for (const sample of cases) {
    if (rows.length) await wait(Math.ceil(60000 / rpm));
    const start = performance.now();
    const result = await api
      .infer(sample)
      .catch((err) => ({ error: failure(err) }));
    const row = {
      model,
      ...sample,
      ms: Math.round(performance.now() - start),
      ...result,
    };
    appendFileSync(path, JSON.stringify(row) + "\n", { mode: 0o600 });
    rows.push(row);
    if ("error" in result) {
      errors++;
      console.log(model, result.error);
      if (errors >= 2 || result.error.startsWith("HTTP 4")) break;
    }
  }
  for (const task of new Set(rows.map((r) => r.task))) {
    const group = rows.filter((r) => r.task === task);
    const times = group.filter((r) => "valid" in r && r.text).map((r) => r.ms);
    const usage = group.flatMap((r) =>
      "neurons" in r && r.neurons !== null ? [r.neurons] : [],
    );
    const avg =
      usage.length === group.length
        ? usage.reduce((a, b) => a + b, 0) / usage.length
        : null;
    console.log({
      model,
      task,
      attempts: group.length,
      failures: group.length - times.length,
      timeouts: group.filter((r) => "error" in r && r.error === "timeout")
        .length,
      valid: group.filter((r) => "valid" in r && r.valid).length,
      passedScreen: group.filter((r) => "correct" in r && r.correct).length,
      medianMs: percentile(times, 0.5),
      p95Ms: percentile(times, 0.95),
      meanNeurons: avg,
      exclusiveDailyCalls: avg ? Math.floor(10000 / avg) : null,
    });
  }
  console.log("Local results", path);
}

const [action, model] = process.argv.slice(2);
if (!action) {
  console.table(models.map((model) => ({ model, calls: suite(model).length })));
  console.log(
    "Offline plan only. Use --verify, --smoke or --run with one exact model ID.",
  );
} else if (
  !models.includes(model) ||
  !["--verify", "--smoke", "--run"].includes(action)
) {
  console.error("Expected a supported action and exact model ID");
  process.exitCode = 1;
} else {
  try {
    if (action === "--verify") {
      await connection(model).verify();
      console.log(model, "listed");
    } else {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      await run(model, action === "--smoke");
    }
  } catch (err) {
    console.error(model, failure(err));
    process.exitCode = 1;
  }
}
