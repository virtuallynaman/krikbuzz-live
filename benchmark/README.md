# Cricket AI feasibility check

Offline by default. Run `pnpm benchmark` to list models and request counts. Only synthetic fixtures go to providers. Results stay under ignored `.local/benchmarks`. Cloudflare Gemma 4 26B is the integrated model. See the Dec 25 screening below.

## Eligibility checks on 22 December 2026

[Google pricing](https://aistudio.google.com/docs/pricing) lists free text input and output for Gemma 4 and both Flash-Lite candidates. Check each model's [project quotas](https://aistudio.google.com/rate-limit) before inference. [Google limits](https://ai.google.dev/gemini-api/docs/rate-limits) depend on the account. Record remaining daily requests, RPM and TPM. Do not infer eligibility from catalog presence alone.

[Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists a shared 10,000 neurons/day and excludes these three candidates from its paid-only list. [Default text generation limit](https://developers.cloudflare.com/workers-ai/platform/limits/) is 300 requests/minute. Confirm account availability and remaining usage. Use a free account without overage billing. Per million input/output tokens, [GLM](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/) costs 5500/36400 neurons, [Gemma](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) 9091/27273 and [Guard](https://developers.cloudflare.com/workers-ai/models/llama-guard-3-8b/) 44003/2730. Guard is only tested for chat.

## Google free-tier pacing

| Each model | RPM | TPM | RPD | Benchmark RPM ceiling | Local 24h ceiling |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gemini 3.5 and 3.1 Flash-Lite | 15 | 250,000 | 500 | 12 | 400 |
| Gemma 4 26B and 31B | 30 | 16,000 | 14,400 | 22 | 11,520 |

The runner allows at most 80% of each dashboard limit. It estimates tokens conservatively from the longest prompt in the run, reserving one token per UTF-8 byte plus 64 for overhead and up to 256 for output. It spaces requests after each response. Local daily accounting counts recorded attempts in files modified in the last 24 hours, including failures. It cannot see other machines, deleted logs or requests elsewhere in the project. Check remaining dashboard capacity first. Avoid overlapping runs on the same model and leave a minute between runs on that model. There is no paid fallback.

## Run one model at a time

Set local environment variables or use a private, ignored .env.benchmark file. Never use a VITE_ prefix. Google requires GEMINI_API_KEY and GOOGLE_FREE_CONFIRMED=true on an unbilled project. The Google runner uses the model limits in `quota.ts`. Cloudflare requires CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN with account-scoped [Workers AI Read and Edit](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) and CLOUDFLARE_FREE_CONFIRMED=true. Flags are operator confirmations, not automatic billing checks.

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

## Google comparison, Dec 22

All four models were listed. Initial runs stopped after two transport failures. Three incomplete runs received a single small follow-up after cooldown. The table includes repeats. No 429s or paid fallback. Across 32 requests, five HTTP 503s, six 12-second timeouts and two empty replies left 19 usable outputs.

| Google model | Usable / attempts | Observations |
| --- | ---: | --- |
| Gemini 3.5 Flash-Lite | 11/13 | All moderation and intent cases correct, median 4.68 s and 4.54 s. One of three commentary calls succeeded. |
| Gemini 3.1 Flash-Lite | 8/10 | One timeout on Hinglish abuse and one 503. Commentary added unsupported details despite passing the lexical check. |
| Gemma 4 26B | 0/5 | Three 503s and two empty responses near the output cap. |
| Gemma 4 31B | 0/4 | Four timeouts. |

Start with Cloudflare Gemma for all three tasks to minimize operational complexity. Keep delivery generation asynchronous and cached. Recheck from the deployment region before treating these small, time-specific samples as representative.

## Integration screening, Dec 25

Used the existing free account and synthetic data only. A one-off pass requested four commentary candidates for each of ten scoring outcomes with Aarav batting and Raj bowling. Some no-ball phrasings assigned extras to the batter. Edited those and retained reviewed variants with player slots for the full rotation.

A separate check called the server adapter with the new prompts, synthetic inputs and a stubbed usage ledger. The six original moderation labels and four intent labels were correct, including the two refusals. All four commentary pairs passed full-clause validation for a no-ball, dot, four and wicket. These checks used the actual model. The automated PostgreSQL and browser suites use controlled inference responses. The original benchmark command still measures its original prompts.

Mean reported neurons per runtime prompt were approximately 0.91 for moderation, 1.03 for intent and 1.54 for commentary. The 24 calls across the two passes used about 37.1 neurons. At the observed mean, adding a pair to all 222 keys would use about 342 neurons once, before failures or retries. No full online refill or sustained quota test was performed. The small samples cannot predict public accuracy, latency or consumption. Recheck in the deployment region.

## Runtime verification, Dec 25

Ran the application locally with Cloudflare Gemma, a disposable PostgreSQL 18 database, synthetic fan accounts and 50 native WebSocket clients. Used the existing free-account confirmation. The separate verifier in [tests/live-ai.ts](../tests/live-ai.ts) exercised the same routes, provider adapter, cache and clock as the app. It called the refill method a bounded number of times so it could keep the full background queue stopped. The browser check in the [README](../README.md) used simulated responses.

| Run | Real attempts | Replies with usage | Reported neurons | Outcome |
| --- | ---: | ---: | ---: | --- |
| Initial | 11 | 10 | 11.8182 | Cache and opening questions passed. No provider response on an English insult. Chat returned 503. |
| Repeat with timing diagnostics | 6 | 5 | 7.0909 | Cache passed again. A question exceeded 4 s. The stored answer remained correct via fallback. |
| Interactive only | 7 | 6 | 5.7909 | Opening questions passed. The English insult exceeded 6 s and chat failed closed. |
| Stream and recovery | 8 | 8 | 7.2818 | All six moderation labels, delivery timing, target, cooldown and real recovery passed. |

The 29 reported replies total approximately **31.98 neurons** across 32 attempts. Three calls have unknown provider usage, including two confirmed timeouts. These figures exclude the earlier prompt screening. They come from the API response field `result.usage.neurons`. Account-wide billing and remaining quota were not independently measured.

- **Moderation and delivery.** The final run allowed three cricket messages, including Hinglish criticism and aggressive sporting language. English and Hinglish personal abuse and an English threat returned 422. Only approved messages reached PostgreSQL and all 50 sockets. The six calls used 5.50 neurons. All 600 live ball receptions matched stored history. Half overlapped a successful provider request, measured from starting fetch until reading the response. Maximum latency was 8 ms both overall and during inference. Longest tick interval was 2,502 ms.
- **Ask.** At delivery nine the stored score was 13/0 after 1.2 overs. Aarav and Dev tied on six bat runs. The previous over produced seven including the no-ball extra. The classifier correctly identified the supported questions, including Hinglish. A future winner question was refused locally. At delivery 32 the target was 45 with 41 needed. These checks used fixed expectations against the seeded match.
- **Commentary.** Each of two passes generated pairs for the opening no-ball, free-hit dot and regular dot. Reloaded a new cache instance, verified the fourth delivery used a generated line, deliberately corrupted that pair in the disposable database and verified rejection, reviewed fallback, real refill and unchanged historical replay. Four calls consumed 6.0273 and 6.0818 neurons respectively. The full 222-key online refill remains untested.
- **Failure and recovery.** Injected one 429 locally at the provider boundary. Chat returned 503 during cooldown, an uncached wickets question succeeded from stored data, refill paused and a ball still committed. After 61 seconds a real moderation call succeeded and all clients received the approved message. No upstream quota was intentionally exhausted.
- **Accounting.** For the final eight successful replies, the application estimated 7.287 neurons against 7.2818 reported, about 0.07% higher due to rounding. The ledger separately retained 4.646 neurons for the injected 429. An unsuccessful call keeps its reservation as a safety margin. Its actual provider charge can be unknown.

The longer deadline gives slow replies more time within the browser timeout. The later timeout shows that provider availability remains a limitation. Repeat only as needed with sufficient free headroom. See [opt-in commands](../README.md#optional-verification-with-real-inference).
