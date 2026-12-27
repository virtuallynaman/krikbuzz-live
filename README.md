# Krikbuzz Live

Follow a live five-over cricket simulation with ball-by-ball commentary, predictions, a leaderboard, fan chat and grounded match questions. [Open the live demo](https://krikbuzz.duckdns.org/). All seven mandatory areas were exercised on the December 27, 2026 release. [See the live verification results](#public-verification-on-december-27-2026). Use a fresh fan account for testing.

**Live release `cd1083a`** includes the complete game Feed, scrollable chat, inline microphone and 60-second wicket alert interval. [See the deployment checks](#phase-11-final-deployment).

## Using the match centre

The Broadcast layout uses navy, ice blue and the original stadium illustration. The client serves a Latin subset of Adwaita Sans locally in WOFF2 format under the [SIL Open Font License](client/public/fonts/Adwaita-LICENSE.txt). Other scripts use system fonts.

- The batting side appears first. The scoreboard tracks legal overs, run rate, the current over and the chase. W means wicket, `Wd` and `Nb` each add one extra without using a legal ball. `Nb+1` adds two runs, one for the no-ball and one off the bat. The over total includes extras.
- On phones and tablets, use Feed, Predict, Ranks, Chat and Ask. On wider screens predictions and Ask stay alongside the other sections. An admin sees simulation controls in place of predictions.
- Feed starts with the 12 newest matching deliveries. **Show older commentary** includes both innings of this game, even on a mid-chase join or reload. Choose **All balls**, **Boundaries** or **Wickets**. A boundary requires four or six off the bat. Extras alone never qualify. Expand **Over by over** to see every over in playing order, including extras and partial overs. The score and breakdown stay unfiltered. A new game resets the Feed.
- In Chat, scroll the message list below the composer or focus it with Tab and use the arrow or page keys. Home returns to the newest messages. The list keeps your place while the message is in the latest 50.
- A light blue highlight and a message confirming the range identify your locked pick. All three buttons stay disabled for that prediction window. The lock follows your account across reloads and reconnects. When that over begins, the picker moves to the next eligible over.
- Tab to the skip link or section buttons. Enter or Space selects a section. Escape closes the account dialog. Chat and Ask keep drafts when switching sections.
- When connectivity drops, live actions pause and the browser catches up automatically. After a successful online visit, the installed worker and saved public score can restore the scorecard on offline reload.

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

## Voice, offline access, alerts and highlights

To test locally, use `pnpm build`, then run `pnpm --filter @krikbuzz/server dev` and `pnpm --filter @krikbuzz/client exec vite preview --host 127.0.0.1` in separate terminals with the development database running. Open the printed loopback URL. Use a regular profile for install and permission tests. Vite development mode skips worker registration. Use HTTPS outside loopback.

- **Voice** — In Ask, select the microphone inside the question field and speak in English. The stop square cancels listening. Review or edit the transcript and press **Ask**. **Read aloud** plays the returned answer on demand. Recognition and playback are detected independently. [Recognition support varies](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) and the browser may send audio to its speech service. Krikbuzz receives only the submitted text. Deny access, switch sections or cancel to test the typing fallback.
- **Offline scorecard** — Load online first and wait for a live delivery and worker activation. Use the browser’s install menu or Add to Home Screen where available. Disconnect and reload the root page. Check the timestamp and over strip, then reconnect. There is no offline post queue. Clearing site data, storage eviction or blocked storage can remove offline access. An updated worker offers **Reload app** so you can finish a draft first.
- **Wicket alerts** — Open **Wicket alerts** in Feed on a supported browser. Self-hosting requires [private Web Push configuration](DEPLOYMENT.md#optional-phase-8-configuration). Choose **Enable for 1 hour** and accept browser permission. One device gets at most one alert per 60 seconds during that session. Reopening the app does not renew it. Choose **Unsubscribe** to stop early. Alerts are per browser profile and independent of login. [iOS and iPadOS 16.4+ require a Home Screen web app](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). Delivery depends on browser services and OS settings.
- **Innings recap** — Expand the latest completed innings above commentary. Gemma selects a headline and three highlights from server-calculated facts. Only validated choices earn the **AI highlights** label. A local recap covers disabled AI, budget limits, errors and invalid choices. The previous game's chase is labeled at rollover.

`GET /api/matches/demo/summary` returns the latest recap under `summary` or null. `GET /api/matches/demo/push` returns `publicKey` or null. POST to that push path with an `action` of `subscribe`, `status` or `unsubscribe` and the browser's `subscription`. The response contains an expiry timestamp under `expires` or null. Keep subscription data private. These additions leave the mandatory routes and socket payloads unchanged.

## Production deployment

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the production template, DNS, single-host Compose setup, smoke checks, backup and recovery. Use `.env.production.example` separately from the local template. The production stack serves the compiled client and proxies the same API paths and native socket through Caddy. Run `bash tests/production.sh` for a disposable local TLS rehearsal with no AI calls. Run `bash deploy/package.sh` to package committed source after verification. See [public verification](#public-verification-on-december-27-2026) for measured results.

## Enable AI locally

The app starts without AI credentials. Every new delivery has a reviewed commentary line and supported questions have a local fallback. **Sending chat needs moderation** and returns 503 when AI is unavailable. Read access remains open.

To enable the approved Cloudflare Workers AI model, use an existing free account with no paid overages. Check the remaining shared [free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/) first. Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` with account-scoped [Workers AI permissions](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) and `CLOUDFLARE_FREE_CONFIRMED=true` in the private root `.env` for development. Restart the API. For the built server, supply these as process environment variables. The confirmation is an operator assertion. The app cannot inspect billing or other consumers. Never prefix these values with VITE_ or use the benchmark file as runtime configuration.

Enabling AI starts a paced background refill of up to 222 missing commentary pairs per clean rotation cache, plus interactive requests and asynchronous recap selection from public match facts. See [budget and failure behavior](ARCHITECTURE.md#inference-budget). The provider receives synthetic delivery facts, supported question text or a public display name and chat message. Keep private details out of the forms.

### Optional verification with real inference

Use an unbilled account with free quota remaining. Create a private configuration once with `(umask 077 && cp -n .env.example .env)` and edit locally. Keep values out of command arguments and logs. This test needs just the three Cloudflare variables above. The harness supplies disposable local PostgreSQL and a temporary signing key. Leave the development server stopped to avoid its separate background refill.

- `pnpm test:integration --live-ai` exercises the real application and provider with synthetic inputs. It can send up to 15 requests. Allow roughly two minutes, including the cooldown test.
- Append `--interactive` to skip generation when retesting chat and Ask. This caps the run at 11 requests.
- Append `--stream` to check only moderation, live delivery, the chase question and recovery in up to eight requests.
- Append `--benchmark-env` to use only the Cloudflare configuration from a private `.env.benchmark` for this test. This option does not change normal server startup or write credentials to disk.

The verifier prints aggregate usage, timings and statuses. It stops on missing usage, an HTTP error or a transport failure. After a single moderation timeout it checks that the message was withheld, continues with the remaining cases and reports an incomplete run. A second timeout stops the run. No requests start after 25 reported neurons. A request already in flight can exceed that threshold. Each run has a fresh local ledger. Check the account dashboard before repeating, since a timed-out request may still cost neurons. Ordinary tests never contact the provider.

## Test logins

Read scores, rankings, chat and Ask as a guest. To test a fan, choose **Sign up**, use a unique synthetic address such as `fan-<random>@example.org` with the placeholder replaced, and set a fresh password. Sign out and log in with those values. No verification email or shared password is needed. A fan receives 403 on the simulation endpoint. Use the local admin procedure below to test a successful simulation. A private deployment administrator can demonstrate this separately. Do not reuse real passwords or post private details.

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

- `GET /api/health` returns exactly `{"status":"ok"}`. `GET /api/ready` returns `{"status":"ready"}` once the database has a demo ball recorded in the last ten seconds. Otherwise readiness returns 503.

- `GET /api/matches` returns a `matches` array with each match's id, teams, oversPerInnings, lastSeq and lastBall. The optional `?include=gameStart` adds `gameStartSeq`, the first delivery sequence of the current game or null before play. Before the first tick the last sequence is zero and lastBall is null.
- `GET /api/matches/demo/balls?since=100` returns a `balls` array with every committed delivery after 100 through a fixed boundary. Omitting since requests full history. A long-running match can have a very large history.
- `/ws?matchId=demo&since=100` accepts a native WebSocket. Each JSON ball has type `ball`, integer seq, gameId, innings, one-based over and ball, delivery facts, cumulative score and a single `commentary` string on newly recorded balls. Request zero for full replay. Omit since for live-only delivery. Separate leaderboard messages use type `leaderboard` and throughSeq. Only type `ball` advances the cursor. A future cursor closes with code 1008.

## Phase 10 local verification · December 27

Type checks, build and formatting passed. The default run passed 57 tests. The integration run passed 30, including the shared push validation test. The database checks covered a truncated older snapshot, ordered recovery, a blocked alert at 59 seconds, eligibility at 60 seconds, duplicate suppression and unsubscribe.

With 50 local clients, all 600 deliveries arrived. The 99th percentile and maximum latency were both 15 ms. The longest interval was 2,502 ms. With simulated AI and chat, all 150 arrived, maximum 11 ms and longest interval 2,500 ms.

Brave checked layouts from 320 to 1,440 px. A mid-chase join recovered both innings. An offline reload restored 60 deliveries, followed by three in-order replay events on reconnect. Keyboard chat scrolling held the visible row as a new message displaced the oldest. Five sampled axe scans found no violations. Speech, provider responses and push transport were simulated. Physical devices and public delivery were outside this local pass.

## Local verification through Dec 26

`pnpm check` and `pnpm build` passed. Phase 8 passed 56 default tests and 29 tests in the integration run (28 database cases and one shared push validation case). Run `pnpm test:integration bonus` for focused subscription, recap and budget checks. Run `pnpm test:integration social` for only the chat, AI and mixed traffic suite. Both default suites use controlled provider responses and need no AI credentials. Only the separate opt-in verification uses real inference.

| 50 local WebSocket clients | Live receptions | Max latency | Longest tick interval |
| --- | ---: | ---: | ---: |
| Before chat and AI | 600 | 10 ms | 2,500 ms |
| With commentary and the updated hub | 600 | 9 ms | 2,501 ms |
| With six pending simulated AI requests at the first tick and four chat broadcasts | 150 | 6 ms | 2,499 ms |
| Real Cloudflare moderation, including 300 receptions during inference | 600 | 8 ms | 2,502 ms |
| Phase 5 regression | 600 | 15 ms | 2,502 ms |
| Phase 5 with six simulated AI requests and chat | 150 | 19 ms | 2,525 ms |
| Broadcast regression | 600 | 19 ms | 2,503 ms |
| Broadcast with six simulated AI requests and chat | 150 | 12 ms | 2,500 ms |
| Production preparation, direct API | 600 | 69 ms | 2,505 ms |
| Production preparation, simulated AI and chat | 150 | 14 ms | 2,501 ms |
| Pinned containers over local HTTPS and WSS | 600 | 22 ms | 2,502 ms |
| Phase 8 direct API | 600 | 16 ms | 2,502 ms |
| Phase 8 with simulated AI and chat | 150 | 13 ms | 2,499 ms |
| Phase 8 local HTTPS and WSS | 600 | 18 ms | 2,502 ms |

The direct 12-tick integration run checked delivery of the scored leaderboard to all 50 clients, ordering, reconnect and server restart. Latency starts just before the final database insert. The first tick during connection setup counts only toward ordering. The mixed test used three ticks after connection and also checked every chat delivery. Timings vary by machine. The external measurements below use the same delivery timestamp.

The Phase 6 rehearsal on x86-64 checked a locally trusted certificate, forwarded limits, ordered WSS catch-up, PostgreSQL dump and restore, persistence through container recreation and all six migrations. A separate Brave run through Caddy verified authentication, simulation, picks, rankings, unavailable moderation and local Ask. The public deployment subsequently used native ARM64 builds.

Playwright drove two isolated Brave sessions against the built client, local API, PostgreSQL and a simulated provider. Checks covered signup, login, prediction locking across reload, scoring, admin simulation, cross-browser chat, escaping, moderation failures, rate limits, slow responses, Ask, refusals and catch-up after going offline.

Separate browser fixtures checked all sections at 15 widths from 320 to 1,440 px, including the layout breakpoint, long text, loading, empty views, failed requests, retries, keyboard selection and dialog focus. The Broadcast checks covered all three buckets, pending and failed submissions, locks across navigation and reload, reconnect, over changes and game rollover. Checks also covered focus across account, chat and question fields, including a forced-colors check. Nine sampled axe-core scans reported no violations. That layout suite used Chromium. Physical devices and spoken screen-reader output remain unverified.

The [real provider checks](benchmark/README.md#runtime-verification-dec-25) used the production routes and adapters with disposable data. All six moderation examples passed in the focused run. We verified stored answers, a sample of commentary generation and refill, and a successful return to real moderation after a locally injected 429. Earlier runs hit intermittent provider failures. These results span multiple runs.

### Phase 8 browser evidence

The Phase 8 loopback TLS rehearsal applied all eight migrations and passed backup, restore and container restart checks. Headless Brave passed installability checks, restored a local PostgreSQL score at delivery 14 after an offline reload, resumed at 15 through 18 and activated a replacement worker. A separate regression replayed 25 missed balls. Real local HTTP, WebSocket, signup, admin, predictions, rankings, chat and Ask flows passed. Tested layouts from 320 to 1,440 px and sampled axe checks.

Speech, push subscription and Gemma decisions were simulated. The real Ask endpoint answered the dictated draft from local data. A real encrypted Web Push request was prepared locally. DevTools injected its plaintext into a real background worker and the resulting browser notification matched. No push service, live AI, physical phone, actual installation, spoken screen reader or public Phase 8 verification was involved.

## Public verification on December 26, 2026

Release `d274b3f` ran on one ARM64 host in Mumbai. All nine files served from the client build matched the release archive byte for byte. HTTP redirected to HTTPS. The workstation verified the public certificate and used native WSS with normal trust checks.

| External run | Clients × deliveries | Received | Worst latency | Longest interval |
| --- | ---: | ---: | ---: | ---: |
| Initial deployment with inference disabled | 50 × 12 | 600/600 | 41 ms | 2,501 ms |
| Workers AI active | 50 × 12 | 600/600 | 40 ms | 2,502 ms |
| After host reboot, Workers AI active | 50 × 12 | 600/600 | 286 ms | 2,505 ms |

Each run compared socket messages to stored history and verified three replayed balls followed by a live delivery. The clients shared one external workstation with a synchronized clock. These short samples exclude maintenance. Enabling inference interrupted deliveries for 3.306 s and the controlled host reboot for 22.617 s. After reboot, a separate client resumed from 105, received 106–116 in order and then live ball 117. The certificate, accounts, predictions, chat and commentary cache persisted. A separate database restored the encrypted backup through ball 82.

## Public verification on December 27, 2026

### Phase 11 final deployment

**Release `cd1083a` passed public acceptance on the existing Mumbai ARM64 host.** The API and web containers were replaced separately. The database stayed up. The encrypted backup restored off-host through sequence 33,361. All 15 public client files matched the release. The interval between deliveries across the API change was 1,323 ms. A socket from the pre-cutover cursor replayed 61 events followed by live delivery 33,514.

#### Status

| Check | Public result |
| --- | --- |
| M1 · Accounts | Synthetic fan signup and login, anonymous 401, fan 403 and one verified admin advance passed. |
| M2 · Score and commentary | Recomputed 573 deliveries including 35 illegal deliveries. Game 556 matched all 39 deliveries through 33,550, six boundaries and four wickets. All seven overs across both innings matched the stored deliveries and totals. |
| M3 · Realtime | 50 external WSS clients received **600/600** deliveries at 33,474–33,485. Maximum commit-to-receipt upper bound **198 ms**, longest tick 2,501 ms. Ordered catch-up passed. This single-workstation [measurement](tests/verify-fanout.ts) includes polling delay. |
| M4 · Predictions | Lock survived reload. Duplicate and late requests returned 409. All three buckets settled correctly for a six-run over on HTTP and both socket leaderboards. |
| M5 · Fan chat | Four messages reached both clients and storage. Moderation blocked abuse with 422 and attempt six returned 429. A full list held the reading position on arrival. The composer remained visible and Home returned to the top. |
| M6 and G2 · Ask and highlights | Top scorer agreed with stored bat runs. A future prediction received a refusal. The three highlights for game 556’s chase matched the balls. Equivalent earlier AI selections were available for reuse. |
| M7 · UX | Mobile and desktop browser flows, keyboard control, retry after a simulated lookup failure and live score announcements passed. Six sampled axe checks found no violations. |
| Voice | The inline button switched to Stop while listening. Denied microphone access preserved the draft. This host had zero playback voices. Simulated speech exercised cancellation, editing and exact read-aloud text against the live Ask endpoint. Physical recognition and audible playback were last confirmed by the owner on Phase 9. |
| Wicket alerts | With automated permission, Firefox received two real Mozilla Push notifications for wickets 62.499 seconds apart. Four intervening wickets did not replace the first notification. Unsubscribe passed. |
| G1 · Redis | Deferred. A single API instance owns the clock and fan-out. |

**PWA upgrade.** An open Phase 9 tab retained a draft through the update prompt. The first automated check sampled both shell caches during activation. To repeat the transition after cutover, an isolated Brave profile loaded the verified Phase 9 static files with live match data, then took the new worker from production. Only the new shell remained. The old 12-event snapshot at 33,544 expanded to all 34 events through 33,545, matching stored history. An offline reload retained all 34. Reconnecting replayed 33,546–33,550 in order. The next game reset the filter, expansion and history at 33,574. Offline networking was emulated.

At 10:52 UTC all three services were healthy. History was contiguous through 33,587 with no missing commentary in the cutover sample. These checks cover a short observation window. Continue [operational monitoring](DEPLOYMENT.md#acceptance-and-monitoring).

### Phase 9 deployment earlier that day

Release `0d0c09f` ran on the same host before Phase 11. The owner subsequently confirmed mobile and desktop use, offline recovery, voice input and output, alerts, prediction locks, moderation, rate limits and reconnection on that release. All 15 public files matched the reviewed archive. HTTP redirected to HTTPS. The API and Caddy were replaced separately. PostgreSQL stayed up while the API applied migrations 007 and 008. A client replayed 27 balls after the pre-upgrade cursor 22,489, then received 22,517 live. Isolated restores verified the encrypted backups before and after the upgrade through 22,437 and 22,622 respectively.

**Realtime measurement.** One external workstation received 600/600 deliveries across 50 native WSS clients, sequences 22,512–22,523. Every payload matched stored HTTP history. The largest upper bound from commit to receipt was **210 ms** and the longest delivery interval was 2,509 ms. Three replayed balls arrived in order before the next live ball. A separate timestamp test received all 600 but reported negative delays, so its latency was discarded. The [single-clock verifier](tests/verify-fanout.ts) times each receipt from a read that still saw an earlier cursor. This includes polling delay. See [method and assumptions](DEPLOYMENT.md#acceptance-and-monitoring).

| Feature | Phase 9 public evidence |
| --- | --- |
| Health and readiness | Exact health and fresh-delivery readiness passed. |
| M1 · Auth and roles | Fan signup and login, anonymous 401, fan 403 and existing admin login and advance passed. |
| M2 · Live score | Recomputed 594 recent deliveries including 35 illegal deliveries. The score, feed and accessible announcement matched five additional live updates. |
| M3 · Realtime | 50 viewers and ordered replay passed. A browser resumed from 22,548 with 22,549–22,553. |
| M4 · Predictions | The locked choice survived reload. Duplicate and late requests returned 409. Six runs in game 374’s third over awarded 3, 10 and 3 points across the three buckets. HTTP and both socket leaderboards agreed. |
| M5 · Chat | Two subscribers and stored history matched four accepted messages. Real moderation blocked abuse with 422. The sixth attempt returned 429. |
| M6 · Commentary and Ask | Of the first 160 deliveries after cutover, all matched stored commentary keys and 67 lines matched generated alternatives. The top scorer agreed with bat runs. A future prediction was refused. |
| M7 · Mobile and accessibility | Isolated Brave contexts, 320–1,280 px layouts, keyboard, loading, empty rankings and recovery after a browser-induced failure passed. Four axe samples found no violations. |
| G2 · AI highlights | A fresh Cloudflare selection for game 374’s chase appeared in the browser. SQL and public balls 22,557–22,580 confirmed Vikram’s 24 runs, five boundaries and 12 runs in over three. Bengaluru reached 35/1. Of the first seven recaps including startup recovery, two used AI and five showed the local “Innings recap” fallback. |
| Wicket alerts | Two genuine Firefox subscriptions used Mozilla Push with automated permission. Notifications matched wickets 22,502 and 22,608. The second wicket occurred with the site tab closed. The notification was present when the tab reopened. Firefox stayed running. Both profiles unsubscribed. |
| Offline scorecard | Brave reported no installability errors. The worker cached 13 static paths. Browser network emulation restored 22,514 on reload and 22,613 after closing and restarting Brave. Both reconnected from the saved cursor and replayed four events. |
| Voice Ask | Real browser APIs exposed dictation and playback. Automated microphone denial preserved the draft and typed Ask worked. The host had zero voices and showed the playback fallback. The owner subsequently verified successful dictation and audible playback. |
| G1 · Redis | Deferred. One API process owns the simulator and socket hub. |

Additional device coverage can include Android and iPhone Home Screen installs, cold offline launch across a game change, fully closed-app alerts, tap-to-open, expiry, unsubscribe and spoken score announcements with a screen reader.

At 03:16 UTC the production ledger estimated 22.291 neurons across chat, Ask and background work against the 8,000 daily application limit. This excludes separate local testing and other account activity. Workers AI availability and shared quota can vary. Commentary uses reviewed lines plus asynchronously generated alternatives. Chat fails closed when moderation is unavailable. See [operations](DEPLOYMENT.md) for monitoring and recovery.

## AI usage log

- Dec 22 — Codex helped compare hosting and inference options, scaffold the workspace, and write HTTP and WebSocket tests. The local tests exercise real connections. No cloud resources were created.
- Dec 22 — Codex prepared [synthetic AI benchmark cases and evaluation criteria](benchmark/README.md). Offline grading tests pass. Cloudflare returned 32 responses across three models. Manual review found invented details in GLM commentary and missed personal abuse in Guard. Google free-tier screening found 19 usable responses in 32 attempts. See the benchmark notes for limitations.
- Dec 22 — Codex implemented the scoring rules, match storage, replay and web feed. Verified rollback with a failing SQL constraint, compared committed history with independent WebSocket clients and injected a lost publication. No runtime model calls are required for the feed.
- Dec 22 — Codex implemented authentication, role checks, over predictions and leaderboard updates. Tested both database lock orders, 16 concurrent duplicates, an injected settlement failure and a partial winning over. Separate headless Brave sessions verified signup, login, reload, admin simulation and a shared 10-point result.
- Dec 25 — Codex implemented chat, the inference budget, commentary, Ask and frontend integration. Tests forced malformed output, timeout, quota exhaustion, pending moderation, failed inserts and invalid cached lines. An initial browser fixture accidentally matched its own moderation policy. Correcting the fixture to inspect the submitted value made the test meaningful.
- Dec 25 — Cloudflare Gemma generated four candidate lines for each of ten delivery outcomes. Reviewed and edited the reusable lines, especially no-balls where some candidates wrongly credited extras to the batter. A separate synthetic check with the runtime prompts passed six moderation cases, four intent cases and four commentary pairs. These are small samples. See [benchmark notes](benchmark/README.md).
- Dec 25 — Codex added a bounded Workers AI verifier. Review exposed an unstable cache refill order and the first passes hit interactive timeouts. Refills now follow delivery order. The interactive deadline increased from four to six seconds. Timeouts remain possible and chat fails closed. The final eight-call run passed after splitting out previously verified checks.
- Dec 25 — Codex built the responsive match centre and original SVG artwork. A 500-delivery test checked over totals, legal balls and game changes. Reviewing screenshots exposed a wrapped Ask button and cropped floodlights. Fixed both and added browser checks for control wrapping. Local browser tests used controlled AI replies and consumed no provider quota.
- Dec 26 — Codex prototyped three directions using one saved match state and integrated the selected Broadcast design. Browser review caught disabled styling hiding the selected range and a leaderboard refresh briefly disabling new picks. The selected style now wins, routine points refreshes run in the background and the client confirms picks against server data. No real inference was used for these checks.
- Dec 26 — Codex clarified combined no-balls, checked scoring and browser fit, audited the routes and prepared the production stack. The proxy needed explicit one-hop trust for separate IP limits. A database-only readiness check could miss a stalled feed. Verified both fixes, anonymous and authenticated paths, container recreation, restore and 50-client local WSS delivery. No provider calls or public deployment during this work.
- Dec 26 — Codex deployed the reviewed release, used synthetic accounts to exercise real Workers AI and verified public HTTPS, native WSS, browser behavior, reboot recovery and an isolated database restore. The owner configured the dedicated token privately. The benchmark configuration stayed separate.
- Dec 26 — Codex added editable browser dictation and playback, an offline shell with public score recovery, device alerts and grounded recap selection. Offline testing caught a browser reporting online during failed requests. A compiled-server test caught an incompatible push import. A shutdown warning led to waiting for the last recap before closing PostgreSQL. Verified all 16 seeded innings, rejected duplicate and fabricated highlights, and reused selections across repeated rotations. No real inference or external push was used in Phase 8.
- Dec 27 — Codex checked rollback, added a single-clock fan-out test and verified real Web Push and recap selection from a local installation. Three Cloudflare calls reported 5.8 neurons combined. The first returned HTTP 200 but produced a local fallback. Two fresh runs returned validated AI choices. The model ranks calculated facts and never supplies the score text.
- Dec 27 — Codex deployed the reviewed build and checked real Cloudflare selection against SQL, the public history and the browser. The first recovered innings used the fallback. For game 374, the production model selected highlight indices 0, 3 and 1 with no earlier cached selection for those facts. Real Mozilla notifications matched two stored wickets. Network failure and browser permissions were automated.
- Dec 27 — Codex added game-scoped replay, commentary filters, the over breakdown, bounded chat scrolling, inline voice controls and a 60-second alert interval. A rotation test checked the feed cap and over totals. Tests distinguished bat runs from penalties and checked a truncated snapshot against stored history. Browser automation initially matched both the chat input and list. An exact label resolved the ambiguity. No live model calls or external pushes were needed for Phase 10.
- Dec 27 — Codex packaged and secret-scanned the approved commit, verified the encrypted restore, prepared rollback and deployed the API and client separately. The first upgrade test read Cache Storage during activation. A repeat with the verified previous shell checked cache retirement, full history, offline reload and rollover against live data. Browser speech was simulated for successful recognition and playback. Real push and external WebSocket measurements used the production services.
