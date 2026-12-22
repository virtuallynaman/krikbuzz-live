# Krikbuzz Live

Mobile cricket match centre in development. Follow the demo, predict the next over and watch the live leaderboard. No live link or test accounts yet.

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

## Match feed

- `GET /api/matches` returns a `matches` array with each match's id, teams, oversPerInnings, lastSeq and lastBall. Before the first tick the last sequence is zero and lastBall is null.
- `GET /api/matches/demo/balls?since=100` returns a `balls` array with every committed delivery after 100 through a fixed boundary. Omitting since requests full history. A long-running match can have a very large history.
- `/ws?matchId=demo&since=100` accepts a native WebSocket. Each JSON ball has type `ball`, integer seq, gameId, innings, one-based over and ball, delivery facts and cumulative score. Request zero for full replay. Omit since for live-only delivery. Separate leaderboard messages use type `leaderboard` and throughSeq. Only type `ball` advances the cursor. A future cursor closes with code 1008.
- `pnpm test:integration` measured 600 live receptions on 50 local clients over 12 ticks on Dec 22. All 50 clients received the scored leaderboard. P99 and maximum were both 13 ms from the timestamp before the final database insert. Longest interval was 2,502 ms. The first tick was checked for ordering only since some fans may still have been connecting. Repeat from outside the deployment network before evaluating public performance.

## Status

| Feature | Local | Live |
| --- | --- | --- |
| GET /api/health | Exact response tested | Pending |
| GET /api/ready | Passed PostgreSQL 18 smoke test | Pending |
| Simulator, scoring, persistence and match endpoints | Unit and PostgreSQL tests passed | Pending |
| /ws delivery and replay | 50 clients, disconnect, gap and process restart passed | Pending |
| Auth, roles and admin simulation | PostgreSQL and browser checks passed | Pending |
| Prediction locking, settlement and live leaderboard | Race, rollback, rollover and browser checks passed | Pending |
| Chat | Pending | Pending |
| Commentary, Q&A, moderation and bonus features | Pending | Pending |

## AI usage log

- Dec 22 — Codex helped compare hosting and inference options, scaffold the workspace, and write HTTP and WebSocket tests. The local tests exercise real connections. No cloud resources were created.
- Dec 22 — Codex prepared [synthetic AI benchmark cases and evaluation criteria](benchmark/README.md). Offline grading tests pass. Cloudflare returned 32 responses across three models. Manual review found invented details in GLM commentary and missed personal abuse in Guard. Google free-tier screening found 19 usable responses in 32 attempts. See the benchmark notes for limitations.
- Dec 22 — Codex implemented the scoring rules, match storage, replay and web feed. Verified rollback with a failing SQL constraint, compared committed history with independent WebSocket clients and injected a lost publication. No runtime model calls are required for the feed.
- Dec 22 — Codex implemented authentication, role checks, over predictions and leaderboard updates. Tested both database lock orders, 16 concurrent duplicates, an injected settlement failure and a partial winning over. Separate headless Brave sessions verified signup, login, reload, admin simulation and a shared 10-point result.
