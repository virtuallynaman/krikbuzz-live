# Krikbuzz Live

Mobile cricket match centre in development. Follow the demo with commentary, predict the next over, watch the leaderboard, chat and ask questions. No live link or test accounts yet.

## Local setup

Use Node 24.12+ or 26, pnpm 11.22.0, Docker and Compose. Copy `.env.example` to `.env` and replace both database placeholders with the same random hex password. Set JWT_SECRET separately with the output of `openssl rand -hex 32`. Production requires the key. Omitting it in development generates a fresh key on every server restart. Do not use production credentials.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait db
pnpm dev
```

The API runs SQL migrations on startup and starts one simulator. Open the URL printed by Vite. The development proxy forwards /api and /ws to the server on loopback port 3000. PostgreSQL listens locally on port 5433. Stop the database with `docker compose down`. Its named volume persists.

Run `pnpm check`, `pnpm test` and `pnpm build`. The default tests use loopback without PostgreSQL and skip the separate database suite.

Run `pnpm test:integration` from the root with Bash, OpenSSL and Docker Compose available. It builds the server, starts a disposable PostgreSQL 18 database on a random loopback port, exercises the real API and WebSocket streams, then removes its test volume. Allow about a minute. This needs no AI credentials.

## Enable AI locally

The app starts without AI credentials. Every new delivery has a reviewed commentary line and supported questions have a local fallback. **Sending chat needs moderation** and returns 503 when AI is unavailable. Read access remains open.

To enable the approved Cloudflare Workers AI model, use an existing free account with no paid overages. Check the remaining shared [free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/) first. Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` with account-scoped [Workers AI permissions](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) and `CLOUDFLARE_FREE_CONFIRMED=true` in the private root `.env` for development. Restart the API. For the built server, supply these as process environment variables. The confirmation is an operator assertion. The app cannot inspect billing or other consumers. Never prefix these values with VITE_ or use the benchmark file as runtime configuration.

Enabling AI starts a paced background refill of up to 222 missing commentary pairs per clean rotation cache, plus interactive requests. See [budget and failure behavior](ARCHITECTURE.md#inference-budget). The provider receives synthetic delivery facts, supported question text or a public display name and chat message. Keep private details out of the forms.

## Accounts and predictions

Register a fan in the browser with a display name, valid email and 8–128 character password. For a local admin set ADMIN_EMAIL and ADMIN_PASSWORD to fresh values in the private root .env, run `pnpm --filter @krikbuzz/server create-admin`, then remove those two values. Sign in normally. Existing emails are refused. Admin credentials are never published.

| Route | Behavior |
| --- | --- |
| POST /api/auth/signup | Accepts email, password and name. Returns token and user with status 201. |
| POST /api/auth/login | Accepts email and password. Returns token and user. |
| GET /api/auth/me | Restores the current authenticated account. |
| POST /api/matches/demo/simulate | Admin advances one generated delivery. |
| POST /api/matches/demo/predictions | Fan submits e.g. `{"innings":1,"over":2,"bucket":"6-10"}`. Only the next over is open. |
| GET /api/matches/demo/predictions | Fan's own current and upcoming picks. |
| GET /api/matches/demo/leaderboard | Public gameId, throughSeq and leaderboard entries with userId, name and points. |

Protected requests use `Authorization: Bearer <token>`. Missing or invalid tokens return 401, wrong roles 403, invalid prediction fields 400 and late or duplicate picks 409. The UI adds X-Game-Id to guard against stale submissions across loops. Overs and innings start at one. Pick `0-5`, `6-10` or `11+` before the first delivery. Score 10 for a correct bucket, 3 for an adjacent bucket and 0 otherwise. See [architecture](ARCHITECTURE.md) for short overs and game rollovers.

## Fan chat and Ask the Match

| Route | Behavior |
| --- | --- |
| GET /api/matches/demo/chat | Public `{"messages":[...]}` with up to 50 recent messages, oldest first. |
| POST /api/matches/demo/chat | Authenticated `{"text":"What a six!"}` returns 201 and `{"message":{...}}`. Fans and admins can post. |
| POST /api/matches/demo/ask | Public `{"question":"Who is the top scorer?"}` returns `{"answer":"..."}` including for refusals. |

Send one line of up to 280 characters. Five valid attempts per account in any rolling ten seconds, including blocked or failed attempts. A sixth returns 429. Abuse returns 422. Unavailable or ambiguous moderation returns 503. Only approved messages reach storage and the match socket as `{"type":"chat","message":{...}}`. Chat spans game loops within the same match.

Ask about the current game in up to 240 characters, with a limit of 30 requests per minute per source IP. Try “Who has scored the most runs?”, “Pichhle over mein kitne run bane?” or “What’s the target?”. Also supports current score, wickets, run rate and last delivery. Vocabulary is deliberately limited. Predictions, other games and unsupported questions receive a refusal. Answers are snapshots. Ask again to refresh.

## Match feed

- `GET /api/matches` returns a `matches` array with each match's id, teams, oversPerInnings, lastSeq and lastBall. Before the first tick the last sequence is zero and lastBall is null.
- `GET /api/matches/demo/balls?since=100` returns a `balls` array with every committed delivery after 100 through a fixed boundary. Omitting since requests full history. A long-running match can have a very large history.
- `/ws?matchId=demo&since=100` accepts a native WebSocket. Each JSON ball has type `ball`, integer seq, gameId, innings, one-based over and ball, delivery facts, cumulative score and a single `commentary` string on newly recorded balls. Request zero for full replay. Omit since for live-only delivery. Separate leaderboard messages use type `leaderboard` and throughSeq. Only type `ball` advances the cursor. A future cursor closes with code 1008.

## Local verification on Dec 25

`pnpm check` and `pnpm build` passed. All 44 default tests and 24 disposable PostgreSQL tests passed. Run `pnpm test:integration social` for only the chat, AI and mixed traffic suite. Automated tests use controlled provider responses and need no AI credentials.

| 50 local WebSocket clients | Live receptions | Max latency | Longest tick interval |
| --- | ---: | ---: | ---: |
| Before chat and AI | 600 | 10 ms | 2,500 ms |
| With commentary and the updated hub | 600 | 9 ms | 2,501 ms |
| With six pending simulated AI requests at the first tick and four chat broadcasts | 150 | 6 ms | 2,499 ms |

The 12-tick run checked delivery of the scored leaderboard to all 50 clients, ordering, reconnect and server restart. Latency starts just before the final database insert. The first tick during connection setup counts only toward ordering. The mixed test used three ticks after connection and also checked every chat delivery. Timings vary by machine. Repeat from outside the deployment network before claiming public performance.

Isolated Brave sessions with a simulated provider verified signup, prediction locking and scoring, admin simulation, reload, cross-browser chat, escaped text, blocked messages, moderation outages, Ask, refusals and commentary. Layout checks passed at 320, 390 and 1,280 px.

## Status

| Feature | Local | Live |
| --- | --- | --- |
| GET /api/health | Exact response tested | Pending |
| GET /api/ready | Passed PostgreSQL 18 smoke test | Pending |
| Simulator, scoring, persistence and match endpoints | Unit and PostgreSQL tests passed | Pending |
| /ws delivery and replay | 50 clients, disconnect, gap and process restart passed | Pending |
| Auth, roles and admin simulation | PostgreSQL and browser checks passed | Pending |
| Prediction locking, settlement and live leaderboard | Race, rollback, rollover and browser checks passed | Pending |
| Fan chat, rolling limit and moderation | PostgreSQL, socket and browser checks passed | Pending |
| Commentary and Ask the Match | Rotation, grounding, failure and browser checks passed | Pending |
| Mobile UX and accessibility | Initial checks only, full review pending | Pending |
| Bonus features | Pending | Pending |

## AI usage log

- Dec 22 — Codex helped compare hosting and inference options, scaffold the workspace, and write HTTP and WebSocket tests. The local tests exercise real connections. No cloud resources were created.
- Dec 22 — Codex prepared [synthetic AI benchmark cases and evaluation criteria](benchmark/README.md). Offline grading tests pass. Cloudflare returned 32 responses across three models. Manual review found invented details in GLM commentary and missed personal abuse in Guard. Google free-tier screening found 19 usable responses in 32 attempts. See the benchmark notes for limitations.
- Dec 22 — Codex implemented the scoring rules, match storage, replay and web feed. Verified rollback with a failing SQL constraint, compared committed history with independent WebSocket clients and injected a lost publication. No runtime model calls are required for the feed.
- Dec 22 — Codex implemented authentication, role checks, over predictions and leaderboard updates. Tested both database lock orders, 16 concurrent duplicates, an injected settlement failure and a partial winning over. Separate headless Brave sessions verified signup, login, reload, admin simulation and a shared 10-point result.
- Dec 25 — Codex implemented chat, the inference budget, commentary, Ask and frontend integration. Tests forced malformed output, timeout, quota exhaustion, pending moderation, failed inserts and invalid cached lines. An initial browser fixture accidentally matched its own moderation policy. Correcting the fixture to inspect the submitted value made the test meaningful.
- Dec 25 — Cloudflare Gemma generated four candidate lines for each of ten delivery outcomes. Reviewed and edited the reusable lines, especially no-balls where some candidates wrongly credited extras to the batter. A separate synthetic check with the runtime prompts passed six moderation cases, four intent cases and four commentary pairs. These are small samples. See [benchmark notes](benchmark/README.md).
