# Krikbuzz Live

Mobile cricket match centre in development. The current screen checks API connectivity. No live link or test accounts yet.

## Local setup

Use Node 24.12+ or 26, pnpm 11.22.0, Docker and Compose. Copy `.env.example` to `.env` and replace both placeholders with the same random hex password. Do not use production credentials.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait db
pnpm dev
```

Open the URL printed by Vite. The development proxy forwards /api and /ws to the server on loopback port 3000. PostgreSQL listens locally on port 5433. Stop the database with `docker compose down`. Its named volume persists.

Run `pnpm check`, `pnpm test` and `pnpm build`. Contract tests start a temporary server on loopback and do not require a database.

## Status

| Feature | Local | Live |
| --- | --- | --- |
| GET /api/health | Exact response tested | Pending |
| GET /api/ready | Passed PostgreSQL 18 smoke test | Pending |
| /ws | Native handshake and cursor validation tested | Pending |
| Simulator, ball persistence, replay and scoring | Pending | Pending |
| Auth, predictions, leaderboard and chat | Pending | Pending |
| Commentary, Q&A, moderation and bonus features | Pending | Pending |

## AI usage log

- Dec 22 — Codex helped compare hosting and inference options, scaffold the workspace, and write HTTP and WebSocket tests. The local tests exercise real connections. No cloud resources were created.
- Dec 22 — Codex prepared [synthetic AI benchmark cases and evaluation criteria](benchmark/README.md). Offline grading tests pass. Cloudflare returned 32 responses across three models. Manual review found invented details in GLM commentary and missed personal abuse in Guard. Google free-tier screening found 19 usable responses in 32 attempts. See the benchmark notes for limitations.
