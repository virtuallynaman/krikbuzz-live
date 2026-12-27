# Krikbuzz Live

**[Open the live demo](https://krikbuzz.duckdns.org/)** · [Architecture](ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md) · [Deployment](DEPLOYMENT.md)

Krikbuzz Live is a mobile-first cricket match centre. I built it around a looping five-over simulation between the Mumbai Mavericks and Bengaluru Blazers. A delivery arrives every 2.5 seconds. Fans can follow the chase, predict the next over, chat and ask questions about the game. If the connection drops, the browser keeps the last score and catches up in order.

## Try it in a minute

1. Open the demo as a guest. In **Feed**, choose **Boundaries** or **Wickets**, expand **Over by over** and compare the markers with the score. **Show older commentary** reaches back to the start of this game, even if you joined during the chase.
2. Ask **“Who is the top scorer?”** Then try **“Who will win tomorrow?”** to see how the app handles a question the stored deliveries cannot answer.
3. Sign up as a fan and predict the next over. Reload to check that your pick stays locked. After the over, check **Ranks** for the result.
4. After an online visit and a live delivery, go offline, reload and reconnect. On a supported browser, the saved score appears with its timestamp before missed deliveries arrive.

## Implementation status

| Requirement                     | Status   | What works                                                                                                                                                                      |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 · Authentication             | Live     | Fan registration, Argon2id password hashing, 12-hour JWTs and server-enforced roles.                                                                                            |
| M2 · Live score                 | Live     | Every delivery is stored. Runs include extras. Overs and run rate count legal balls only.                                                                                       |
| M3 · Realtime                   | Live     | Native WebSocket delivery, ordered replay and automatic reconnection.                                                                                                           |
| M4 · Predictions                | Live     | One pick per fan per over. The first delivery locks the over, even if it is a wide or no-ball. Correct picks earn 10 points, adjacent buckets earn 3. Rankings reset each game. |
| M5 · Fan chat                   | Live     | Moderated messages, five attempts per account per ten seconds and a scrollable history that keeps your place.                                                                   |
| M6 · Commentary and Ask         | Live     | A grounded line per delivery, answers calculated from stored facts and explicit refusals for unsupported questions.                                                             |
| M7 · Product quality            | Live     | Responsive layouts, loading and recovery states, keyboard navigation and screen-reader score announcements.                                                                     |
| G1 · Two-instance Redis fan-out | Deferred | One process runs the simulator and WebSocket hub.                                                                                                                               |
| G2 · Innings summary            | Live     | AI selects three verified highlights. A labelled local recap covers unavailable or invalid selections.                                                                          |
| Bonus · Wicket alerts           | Live     | Opt in for one hour, with a 60-second cooldown per device and an unsubscribe control.                                                                                           |
| Bonus · Offline PWA             | Live     | The service worker caches the app shell. The browser saves public scores and the replay cursor.                                                                                 |
| Bonus · Voice Ask               | Live     | Dictate, cancel or edit a question before sending. **Read aloud** plays the answer where supported.                                                                             |

## How it works

I used TypeScript for the React client and Node.js API. Vite builds the client. Express handles HTTP, `ws` handles WebSockets and PostgreSQL 18 stores match data and accounts. Caddy serves the compiled client and proxies HTTPS and WSS on one origin. Docker Compose runs the services on a single AWS EC2 instance.

The simulator commits each ball, its score and any prediction settlement in one PostgreSQL transaction before broadcasting. Each delivery has an increasing `seq` that continues across games. During reconnect, the server buffers new deliveries while replaying committed ones, then switches to live delivery without duplicating the overlap.

Cloudflare Workers AI runs Gemma 4 26B. Commentary comes from reviewed model-generated lines and validated alternatives prepared in the background. Each ball stores its chosen line, so replay stays consistent. For Ask, the model classifies supported questions and the server calculates the answer. For chat, only messages that pass moderation reach storage and other fans.

See the [architecture diagram, data model and trade-offs](ARCHITECTURE.md) and [provider benchmarks](benchmark/README.md).

## Local setup

Use Node.js 24.12+ or 26, pnpm 11.22.0, Docker with Compose and OpenSSL. From the repository root, install the locked dependencies and create a private configuration from [`.env.example`](.env.example).

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
openssl rand -hex 32
```

Replace both `replace_me` values in `.env` with that same output, one in `POSTGRES_PASSWORD` and one in `DATABASE_URL`. Run `openssl rand -hex 32` again and use the second value for `JWT_SECRET`. Keep credentials out of Git and browser-exposed `VITE_` variables.

```sh
docker compose up -d --wait db
pnpm dev
```

Open the URL printed by Vite. PostgreSQL listens on loopback port 5433. The API applies migrations, starts the simulator and listens on port 3000. Vite proxies `/api` and `/ws`. Stop the development processes with Ctrl+C and run `docker compose down` to stop PostgreSQL while retaining its volume.

### Optional services

Without AI credentials, scores, predictions, reviewed commentary and supported local answers work. Chat stays readable. Posting returns 503 if moderation cannot run.

To enable inference, set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.env` using an account-scoped Workers AI token. Check the free plan and shared quota before setting `CLOUDFLARE_FREE_CONFIRMED=true`. Restart the API. Enabling inference also starts background commentary generation.

For push, configure `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` using the [deployment guide](DEPLOYMENT.md). For offline and push testing, run `pnpm build`, then start `pnpm --filter @krikbuzz/server dev` and `pnpm --filter @krikbuzz/client exec vite preview --host 127.0.0.1` in separate terminals with the database running. Use the preview URL. Development mode skips worker registration.

## Test accounts

**Fan — live or local.** Select **Sign up**, enter a display name, a unique address such as `fan-<random>@example.org` with the placeholder replaced, and a fresh 8–128 character password. Registration signs you in immediately. No email verification or shared login is required. Sign out and use **Log in** with the same credentials to test returning access.

**Admin — local only.** Check that `DATABASE_URL` points to your local database. Temporarily set `ADMIN_EMAIL` to an unused address and `ADMIN_PASSWORD` to a unique password in the private root `.env`. With PostgreSQL running, execute the following once.

```sh
pnpm --filter @krikbuzz/server create-admin
```

Remove both admin values from `.env`, then log in normally. **Simulate one ball** advances the match. The command refuses an existing email. Public registration always creates a fan.

## API and WebSocket contracts

Use match ID `demo`. Send JSON bodies with `Content-Type: application/json`. Protected routes require `Authorization: Bearer <token>`. Missing or invalid credentials return 401 and the wrong role returns 403.

| Method | Path | Request and response |
| --- | --- | --- |
| GET | `/api/health` | `{"status":"ok"}` |
| POST | `/api/auth/signup` | `{email,password,name}` → `{token,user}` |
| POST | `/api/auth/login` | `{email,password}` → `{token,user}` |
| GET | `/api/matches` | `{matches:[...]}` with teams, `lastSeq` and `lastBall`. Add `?include=gameStart` for `gameStartSeq`. |
| GET | `/api/matches/:id/balls?since=<seq>` | `{"balls":[...]}` with every committed delivery after the cursor through a fixed upper bound. |
| POST | `/api/matches/:id/predictions` | Fan. `{innings,over,bucket}` → `{prediction}`. Duplicate or late picks return 409. |
| GET | `/api/matches/:id/leaderboard` | `{gameId,throughSeq,leaderboard}` |
| POST | `/api/matches/:id/chat` | Signed in. `{text}` → `{message}`. Abuse returns 422 and excess attempts return 429. |
| POST | `/api/matches/:id/ask` | `{question}` → `{answer}`, including refusals. |
| POST | `/api/matches/:id/simulate` | Admin. Advances one delivery and returns `{ball}`. |
| WebSocket | `/ws?matchId=<id>&since=<seq>` | Native JSON messages. Each delivery has `"type":"ball"` and an increasing integer `seq`. |

Innings and overs start at 1. Choose `0-5`, `6-10` or `11+` for the next over. Only ball events advance the replay cursor. Reconnect with the last contiguous sequence. Omitting `since` on the socket requests live events only. On the HTTP balls route, omitting it requests the entire simulation history.

## Testing and verification

```sh
pnpm check
pnpm build
pnpm test
pnpm test:integration
```

The integration suite needs Bash, OpenSSL and Docker Compose. It creates a disposable PostgreSQL database and runs real HTTP and WebSocket clients. Neither test command requires provider credentials.

<a name="public-verification-on-december-27-2026"></a>
<a name="phase-11-final-deployment"></a>

**December 27, 2026 · Release `cd1083a`.** The local runs passed 57 default tests and 30 integration tests, with one shared test. On the public deployment, 50 clients received **600/600 deliveries** with a maximum commit-to-receipt upper bound of **198 ms**. Ordered replay passed. Six sampled accessibility scans reported no violations.

[Verification details](docs/VERIFICATION.md) separate production measurements, local tests, simulated browser inputs and physical-device checks.

### Optional verification with real inference

Run `pnpm test:integration --live-ai` only with the server stopped and sufficient free quota. It can make up to 15 real provider requests. See the [test conditions and limits](docs/VERIFICATION.md#provider-checks).

## AI usage log

I used OpenAI Codex extensively for planning, implementation, testing, debugging and deployment. I made the following decisions and reviewed the results throughout development.

| Task | AI assistance | My decisions, review and corrections |
| --- | --- | --- |
| Architecture and implementation | Codex compared stacks and helped implement scoring, persistence, authentication, replay and predictions. | I chose the stack and single-writer architecture. I tested reconnection and prediction locking on mobile and desktop. |
| Provider selection and grounding | Codex built the benchmark and integrated Gemma. GLM invented match details, Guard missed insults and some Gemma lines credited no-ball extras to the batter. | I requested and evaluated the benchmarks and selected Workers AI. The final code separates extras from bat runs and calculates answers from stored facts. |
| Interface and debugging | Codex produced design options, implemented the selected layout and ran responsive browser tests. | I selected the Broadcast design, reviewed screenshots, identified usability problems and requested clearer prediction locks, scrollable chat, full commentary and inline voice controls. |
| Testing and deployment | Codex wrote regression tests, investigated failures, packaged the release and performed the approved deployment and checks. An early upgrade check read the caches before cleanup finished. | I configured AWS infrastructure and DNS, tested offline recovery, speech and alerts on my devices and approved deployment decisions. The repeated upgrade test waited for cache retirement and compared recovered deliveries with stored history. |

## Limitations and next steps

The simulator supports wides, no-balls, free hits and bowled dismissals. It omits byes and run-outs. Ask supports a limited vocabulary, moderation can make mistakes and browser support for speech and push varies. The browser may send audio to its speech service. Krikbuzz receives the submitted question text.

A single host limits availability and fan-out. My next priorities are to test two WebSocket instances with Redis while keeping one authoritative simulator, broaden device and screen-reader coverage, and add batting and bowling tables.
