# Cricket AI feasibility check

Offline by default. Run `pnpm benchmark` to list models and request counts. Only synthetic fixtures go to providers. Results stay under ignored `.local/benchmarks`. No model selected yet.

## Eligibility checks on 22 December 2026

[Google pricing](https://aistudio.google.com/docs/pricing) lists free text input and output for Gemma 4 and both Flash-Lite candidates. Check each model's [project quotas](https://aistudio.google.com/rate-limit) before inference. [Google limits](https://ai.google.dev/gemini-api/docs/rate-limits) depend on the account. Record remaining daily requests, RPM and TPM. Do not infer eligibility from catalog presence alone.

[Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists a shared 10,000 neurons/day and excludes these three candidates from its paid-only list. [Default text generation limit](https://developers.cloudflare.com/workers-ai/platform/limits/) is 300 requests/minute. Confirm account availability and remaining usage. Use a free account without overage billing. Per million input/output tokens, [GLM](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/) costs 5500/36400 neurons, [Gemma](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) 9091/27273 and [Guard](https://developers.cloudflare.com/workers-ai/models/llama-guard-3-8b/) 44003/2730. Guard is only tested for chat.

## Run one model at a time

Set local environment variables or use a private, ignored .env.benchmark file. Never use a VITE_ prefix. Google requires GEMINI_API_KEY and GOOGLE_FREE_CONFIRMED=true on an unbilled project. Set GOOGLE_BENCH_RPM to an integer from 1 through 30 within remaining RPM and TPM limits. Cloudflare requires CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN with account-scoped [Workers AI Read and Edit](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) and CLOUDFLARE_FREE_CONFIRMED=true. Flags are operator confirmations, not automatic billing checks.

```sh
pnpm benchmark --verify gemini-3.1-flash-lite
pnpm benchmark --smoke gemini-3.1-flash-lite
pnpm benchmark --run gemini-3.1-flash-lite
```

Use --verify for catalog only. --smoke optionally checks one case per task. --run checks 13 cases per general model or six for Guard. One complete pass totals 84 inference calls, excluding optional smoke calls. No retries. Stop on first 4xx or second request failure per model. Check each provider's dashboard against actual usage before continuing. Timeout is 12 seconds per request.

## Decision method

Measure local end-to-end response times by task, including cold paths. Report sample count, median, interpolated p95, timeouts, transport failures and malformed output separately. Small sample p95 is directional. Repeat only close finalists on fresh inputs if quota permits. Mumbai latency remains unverified until deployment.

Check false positives on banter and false negatives on insults and threats separately. Ask tests measure exact intent and refusal routing. Numbers must come from SQL in the application. Commentary checks only screen for obvious mismatches and repetition. Manually inspect every line for invented context, names, numbers, shot descriptions and quality. Compare measured tokens including reasoning, and reconcile with dashboard usage. Cloudflare daily estimates assume the entire allowance goes to one task. For a shared budget sum expected calls times mean neurons across tasks and reserve headroom. For Google cap daily demand by RPD, RPM and TPM at peak traffic.

Prefer one reliable model for both interactive tasks if it meets accuracy and latency needs. Use slower models for pre-generation only when their factual quality or capacity warrants it. No live output or latency claims until credentials and account quotas are verified.

## First local Cloudflare pass

All 32 calls returned within 12 seconds. Gemma 4 26B passed six moderation, four intent and three delivery checks with median times of 601, 659 and 835 ms respectively. All commentary variants were grounded on review, though short and repetitive. GLM blocked one benign message, took up to 11.38 seconds for Hinglish and invented commentary details in all three cases. Guard allowed two personal attacks. These samples are too small to establish production accuracy. No live application verification yet.
