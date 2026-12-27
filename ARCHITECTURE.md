# Architecture

```mermaid
flowchart LR
  Browser --> Proxy[Caddy HTTPS and WSS]
  Proxy --> React[React assets]
  Proxy --> Node[Express and ws]
  Node --> DB[(PostgreSQL)]
  Simulator --> Node
  Node --> Budget[AI budget]
  Budget --> DB
  Budget --> AI[Workers AI · Gemma 4 26B]
  Simulator --> Cache[In-memory commentary]
  Refill --> Cache
  Refill --> Budget
  Refill --> DB
  Node -->|committed wicket| Push[Browser push service]
  Push --> Worker[Service worker]
  Worker --> Browser
  Node -->|completed innings| Recap[Verified highlight selection]
  Recap --> DB
  Recap --> Budget
```

Vite supplies the development proxy. The [production configuration](DEPLOYMENT.md) runs one Node process behind Caddy with a private PostgreSQL container. This keeps fan-out local while making the VM a single point of failure. Liveness is independent of database readiness. The readiness probe reads the committed demo event and fails when it is missing or more than ten seconds old. AI availability is separate so a provider outage cannot take down scoring.

Only Caddy exposes host ports. It serves the built client with a same-origin content security policy, proxies the literal API and WebSocket paths and persists certificate data. Its storage is separate from the PostgreSQL 18 data volume. The API runs without root privileges on a read-only filesystem. A dedicated PostgreSQL login creates its schema objects without cluster administration privileges. Initialization runs on an empty volume and migrations run on each API startup. Log rotation bounds Docker log growth. A restart policy handles exits, while monitoring must detect a stalled process. See the [operating guide](DEPLOYMENT.md) for recovery and updates.

### December 27 production update

The [Phase 11 acceptance checks](README.md#phase-11-final-deployment) cover release `cd1083a`. The host ran the new API before serving the new client. The old client could still use the default listing while the new client could request the first sequence. No migration or change to the simulator, proxy, database container, volumes or VAPID identity was required. The original eight migrations remain applied.

Rolling back this release uses the Phase 9 web image followed by its API image in the same Compose project. Both releases serve a compatible worker on the same origin. The Phase 9 worker can replace the new shell. A cached score longer than 12 deliveries exceeds the Phase 9 reader’s limit, so a downgraded client may need an online refresh to save a shorter snapshot. The live database remains authoritative.

## Match state

`server/migrations` contains ordered SQL migrations. The server takes a transaction-scoped advisory lock, checks the migrations table and applies pending files before listening. Keep this directory alongside the server build.

- `matches` owns the sequence counter and current game and innings pointer. Every loop uses the same public id, `demo`.
- `games` records one two-innings contest and its outcome. `innings` holds the latest scoring state for each side, including batter positions, free hit, target and count of all deliveries.
- `balls` stores the complete JSON event as sent, unique by match and sequence. The foreign key to innings uses generated game and innings columns. Indexed ordered reads support replay and game-specific queries. The primary key and event must agree. Events are append-only in the application.
- Rosters live in TypeScript for this fixed demo. The eight-game rotation is deterministic from game id, innings and delivery count. Storing each delivery still matters for historical accuracy after code changes.

## Scoring and simulator

The pure scoring function returns the next state and the event, including the batter and bowler before the delivery. Each innings lasts up to 30 legal balls or ten wickets. A chase ends once the target is reached. The final delivery retains the completed innings score until the next tick. Run rate uses runs times six divided by legal balls and displays zero before the first legal ball.

The demo models bat runs, single wides, no-balls with optional bat runs, free hits and bowled dismissals. It omits byes, run-outs and other dismissal types. Wides and no-balls advance sequence but keep the same delivery number. A no-ball penalty winning the chase is credited alone. Odd bat runs swap ends, as does completing an over.

One process owns the 2.5 s timer. Ticks never overlap. Each locks the match row, reads the latest state, computes the next delivery, updates game, innings and counter and inserts the event on one database connection. A rollback leaves the sequence available. Publish only after commit. If commit outcome is uncertain, disconnect fans so they re-read from their cursor. A restart resumes from the latest commit without manufacturing deliveries for downtime. Only run one server instance. Row locking prevents conflicting writes but cannot coordinate multiple clocks or hubs.

## Identity and simulation controls

The public signup schema only accepts name, email and password. Normalize email before the unique database insert. Store salted Argon2id hashes. Login verifies the password and signs a 12-hour HS256 JWT. Middleware verifies the signature, issuer, subject and expiry, then looks up the current account and role. A deleted account or a demotion therefore takes effect on the next request. Admin creation runs outside the API and refuses existing emails.

The client restores the bearer token from tab-scoped session storage and fetches the current user. Signing out clears the local token. An already copied token remains valid until expiry unless the account disappears or the key changes. The login and signup routes share an in-memory 30-attempt limit per minute per source IP. Direct servers ignore forwarded IPs. Production sets BEHIND_CADDY=true for [one trusted hop](https://expressjs.com/en/guide/behind-proxies.html). [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) discards incoming forwarded address claims by default. The API port must remain unpublished. Revisit this before adding another proxy or CDN.

Admin simulation and the timer share one queue from transaction start through publication. A manual step adds exactly one generated delivery. It does not override game facts, reset the timer or start another loop.

## Prediction transactions

The prediction writer takes the same match row lock as the simulator and reads the last committed event after obtaining that lock. The latest delivery's over is authoritative even if its first ball was a wide or no-ball. When the prediction wins the race it can commit before play starts. When the simulator wins, the request sees the new over and fails. A composite primary key on match, game, innings, over and user also makes parallel duplicate submissions impossible.

The final over of an innings opens the next innings' first over. During the last over of a chase or after an early finish, the next game's first over is open. Accordingly a prediction refers to a match and a numbered game that may not have its first ball yet. The browser sends the optional target game in the X-Game-Id header. An unchanged three-field API request refers to the server's current target. Without a game identifier a client cannot distinguish a stale request for the same innings and over in a later loop.

On over completion or an innings ending, sum all team runs in that over including the delivery just inserted. Award 10, 3 or 0 for distance zero, one or two between ordered buckets. A partial over counts its actual total. A future over skipped by a chase or all-out is void. Pending and void choices have null points. A scored miss has zero. A settlement error rolls back the prediction changes, state, delivery and match cursor together.

The public leaderboard aggregates scored predictions for the active game. It sorts by descending points, then display name and id. The server sends a separate leaderboard snapshot after the committed ball on settlement and game changes. During replay each socket keeps only the newest pending snapshot. The client refetches on reconnection and uses throughSeq to ignore stale HTTP responses. Only ball events move the replay cursor.

## Ordered replay

Register the socket in buffering mode before reading the committed upper bound. Stream indexed pages of 256 events up to that bound. A delivery committed during registration may be present in both history and the queue. Skip sequences already sent, close on a gap and drain the queue synchronously before switching to live. Replay pauses when the socket has over 256 KiB queued. Disconnect very slow consumers rather than growing memory without bound. Heartbeats remove dead sockets.

For a fresh join the browser requests `/api/matches?include=gameStart`. One SQL snapshot supplies both the latest sequence and the first sequence of innings one via `balls_by_game`. The ordinary listing is unchanged. The socket starts one sequence before that game. A valid saved cursor resumes every missed delivery, including across game changes. An older snapshot missing the start of the same game is rebuilt from its first ball. A missing or future cursor starts fresh.

Only a contiguous ball advances the cursor. The browser reconnects from it on a gap, close or ten seconds without data. The initial HTTP boundary keeps live controls paused during catch-up. The app discards the previous game on rollover and caps the feed at 96 events, also the fallback replay window for an older API. The eight seeded games span 55–66 deliveries including extras. A rotation test guards this limit. Revisit it before extending the format or changing the generator.

## Match centre

React keeps one match subscription above all sections. At widths below 56 rem the user selects one of five views. At wider widths predictions and Ask share a side column alongside commentary, rankings or chat. Inactive views stay mounted but hidden, keeping their forms intact and out of the keyboard order. The browser handles focus containment and Escape through a native account dialog. A short polite update announces the latest outcome and score in the commentary view. The entire delivery list would be noisy at a 2.5-second cadence.

The picker uses the same next-over calculation as the server. It matches saved predictions by game, innings and over. A successful POST supplies the confirmed bucket. The browser also reads the authenticated prediction list after login, reload, reconnect or submission. Only a server-confirmed pick gets the selection highlight and pressed state. A failed or timed-out POST triggers a read to detect a pick that may already have committed. The picker keeps a known lock visible during recovery and ignores superseded reads. Routine leaderboard updates refresh settlement data in the background so new choices stay usable.

The scoreboard reads the committed event. The client subtracts legal balls from the innings limit to calculate balls left, then divides runs needed by remaining balls and multiplies by six for the required rate. A result replaces the chase equation when play ends. The first innings total equals the target minus one. The scoreboard displays that side’s runs alone. The over strip counts extras in team runs and leaves a delivery slot open for a wide or no-ball. Nb+1 and its spoken equivalent distinguish the automatic extra from the batter’s run. It omits the total if the recent window may have cut off part of the over.

The over breakdown groups the full game by innings and over, with markers in sequence order and team runs including penalties. Commentary filters the newest-first feed before limiting the initial view to 12 matches. It uses bat runs for boundaries, the wicket flag for dismissals and sequence keys for repeated ball numbers. End-of-over scores come from the unfiltered closing ball even if hidden. Changing games resets expansion and filtering independently of alert settings.

Browser offline events cancel the initial lookup or close the socket and pause retries. Coming online resumes from the in-memory cursor. The next contiguous delivery restores live controls. A network failure without a browser event still uses the socket watchdog and retry path. Built clients can also read a public score across offline reloads. Offline writes are unsupported. Account restoration keeps the token available for retry after a temporary failure and clears it on a 401.

Chat and Ask display progress immediately and a longer wait message after 2.5 seconds. Failed submissions keep the draft. The client never automatically resends a post. A timeout can occur after a server commit. Check chat history or the refreshed picks before retrying. An answer from an earlier game is marked stale when the loop changes.

## Moderated chat

Only authenticated users can post. The server gets the name and id from the account. Lock that user row, prune attempts at least ten seconds old and insert a timestamp only if fewer than five remain. Commit before inference. This rolling window survives restarts and races, bounds stored attempts to five per user and charges blocked attempts without storing their text.

Send only the name and message as quoted data to Gemma. The only accepted result is a single decision, allow or block. A block returns 422. Invalid output, timeout, unavailable credentials and exhausted budgets fail closed with 503. Moderation is probabilistic. Banter, obfuscation, mixed languages and attempts to redirect the model can still cause mistakes.

Insert approved text into `chat_messages` with a snapshot of the moderated name. Broadcast the database result after commit. Each socket checks the match and its send buffer. Chat can interleave with ball replay without changing its cursor. On reconnect the browser merges the latest 50 rows with live messages and POST responses by id and sorts newest first. The focusable list scrolls below the composer. At the top it follows new messages. Elsewhere it restores the first visible row’s offset after a prepend, even when an older row is evicted. Chat has no full replay guarantee. The table retains older rows. Retain the evaluation history through the agreed service window. Review deletion of personal data and backups at retirement.

## Inference budget

One server-only adapter uses [Cloudflare Gemma 4 26B](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) for all tasks. No paid fallback or per-viewer generation. As checked Dec 26, [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists 10,000 shared free neurons per UTC day and 9,091 / 27,273 neurons per million input / output tokens. The [default text generation limit](https://developers.cloudflare.com/workers-ai/platform/limits/) is 300 requests per minute.

| Task | Daily local allowance in neurons | Completion token cap | HTTP timeout |
| --- | ---: | ---: | ---: |
| Chat moderation | 4,000 | 32 | 6 s |
| Question classification | 2,500 | 32 | 6 s |
| Commentary refill and innings selection combined | 1,500 | 96 | 10 s |

A PostgreSQL upsert reserves millineurons in `ai_usage` by UTC day and task before a request. Estimate one input token per UTF-8 byte plus 128 for framing and reserve the maximum completion. Reconcile against reported counts. Keep the reservation if the provider fails or usage is unknown. No transaction or connection waits on the provider. A restart preserves the daily counters. The server permits six calls in flight and 120 attempts per rolling minute in memory. A 401, 403 or 429 pauses calls for at least one minute and respects a longer numeric Retry-After. Interactive calls never retry automatically. The six-second inference deadline leaves two seconds of the browser’s eight-second timeout for the rest of a request. Slow provider responses can still time out.

The 2,000-neuron margin allows for estimation error and some other usage. These estimates cannot enforce account billing or see other databases, benchmarks or changes to pricing. Use only an unbilled free account and compare the dashboard with `SELECT day, task, attempts, millineurons / 1000.0 AS neurons FROM ai_usage ORDER BY day DESC, task;` before enabling public traffic.

## Commentary without inference on the clock

At one delivery per 2.5 seconds a fresh call for each would require 34,560 calls per day. The seeded rotation has 483 deliveries and only 222 distinct keys using bowler, batter, kind, bat runs and free-hit status. Other context is deliberately excluded. The server bundles reviewed Gemma variants with player slots for each scoring outcome, so all eight games are covered before the first connection. A rotation test checks every scheduled event across two cycles.

At startup an independent task reproduces the schedule with the scoring engine and seeds the `commentary` table under a model and prompt version. It validates cached lines on load and processes missing or rejected entries in first-delivery order. PostgreSQL can change the physical order of cache rows after updates. With credentials, the worker asks Gemma to compose two further lines per missing key from interchangeable clauses derived from those facts. Check both full lines against the permitted combinations, including player roles, and reject duplicate or malformed pairs. This trades variety for a strict grounding guarantee. Rejected pairs keep the reviewed lines and can be revisited on restart. The worker waits three seconds between successes, backs off a minute on transport or budget failure and stops when the queue empties. Bump the version when changing the prompt or grammar.

The live transaction only selects an in-memory line by sequence and adds the free-hit call when applicable. The complete line is stored in the ball event before publication. A later refill cannot change replay. Existing events recorded before commentary retain their original fields. The browser still shows their bowler and batter.

## Ask the Match

The public endpoint limits requests per IP. It uses the same proxy boundary as authentication. Check vocabulary and subject before sending a normalized question to the classifier. Accept only an enumerated intent consistent with that question. Refuse unsupported subjects and conflicting labels. If AI fails, use the same narrow local subject and vocabulary checks. A bounded in-memory cache holds up to 256 successful classifications. It contains no scores.

A single parameterized SQL statement joins the active match to that game's stored events, ordered by sequence. This is a small snapshot for five-over innings. The server computes and renders the answer without model-generated SQL, numbers or prose. The top scorer spans both innings and counts bat runs alone, listing ties. The last completed over includes extras and can be from the preceding innings. A partial winning over does not qualify. Score, wickets and run rate refer to the current innings. Target and runs required use the chase state. The last delivery uses its stored outcome. No data, an unset target or no completed over gets an explicit explanation.

## Browser features and innings summaries

### Speech and offline reads

Dictation runs a single en-IN recognition session. Cancel, typing, navigation away from Ask, tab visibility changes and a 20-second timeout stop listening. Late events cannot overwrite a newer draft. Playback uses the exact answer on a separate user action. Both browser APIs are optional. [Web Speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) may use a remote engine. [Speech synthesis](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis) depends on available device voices.

The build generates a stable `/sw.js` with a content-derived cache name. Its allowlist contains only compiled entry points, HTML, the [manifest and icons](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), local font and illustrations. Installation fetches the entire list without credentials. The worker cannot activate on a failed install. HTML navigation tries the network first, and hashed assets from a new release can still reach the network. Only the worker’s own obsolete shell caches are deleted. [Worker lifecycle](https://web.dev/articles/service-worker-lifecycle) checks on navigation, reconnect and hourly while visible let long-running tabs pick up changes. Activation claims tabs and offers a reload without forcing one.

The worker skips authenticated requests and all API paths. It never caches runtime responses. Local storage holds up to 96 contiguous public ball events from one game under `krikbuzz.demo.v1`. The newest event supplies both the server timestamp and the resume cursor. Storage failure leaves the live page usable. A long absence can require a large replay. No chat, voice, Ask, account, push endpoint or personal pick enters either offline store. Tab-scoped login remains separate.

### Wicket alerts

Migration 007 stores one device subscription per endpoint with its two encryption parameters, expiry, last sequence and last send time. Protect these [capability URLs](https://developer.mozilla.org/en-US/docs/Web/API/Push_API) in database dumps. A user gesture starts [PushManager.subscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe) with the public VAPID key. Management requires subscription data. The server accepts only selected Google, Mozilla and Apple HTTPS push paths, rate limits writes and caps sessions at 500. Other push endpoints are unsupported.

After live publication an asynchronous SQL update claims eligible recipients once per sequence and at most once per 60 seconds during the one-hour session. Four send loops per wicket use [web-push](https://github.com/web-push-libs/web-push) with VAPID, encrypted payloads, a 45-second TTL, a shared topic and a five-second socket timeout. A shared notification tag replaces earlier wickets. Failed attempts consume the cooldown to avoid bursts. HTTP 404 and 410 retire a subscription. Expired rows are pruned on subscription and wicket processing. Stopping a session removes the server record and cancels the browser subscription. A send already in flight may still arrive. No replay or retry queue sends historical wickets.

### Exactly three innings highlights

Migration 008 links each recap to the final stored ball. After publication, one indexed read computes batter totals excluding extras, bowler wickets, team runs by over including extras, boundaries and scoreless deliveries. A unique insert claims the final sequence. Equivalent facts across the eight-game loop reuse an existing valid selection. The model receives only prepared headlines and highlight options. It chooses the headline and orders three distinct indices. The server rejects extra fields, invalid indices, repetitions and prose. All visible statistics come from the stored facts. This limits editorial variety while eliminating model-written numbers.

The background ledger retains the name `commentary` and the same combined 1,500-neuron daily cap. The app total stays at 8,000 estimated neurons. No extra provider or viewer-triggered inference is needed. A pending or failed choice renders three local facts. The browser reads once per completed innings and retries briefly while work is pending. Graceful shutdown waits for recaps. On startup, ambiguous pending jobs become local recaps and the most recent missed finish can be recovered. A later repeat of the same facts can try again after a failed generation. An AI label can represent a cache hit. To verify fresh inference, check for an earlier AI row with equal facts, compare the background usage ledger and independently recompute the selected facts from the innings. The shared ledger also counts commentary refills.

## Capacity and limits

One automatic delivery every 2.5 seconds produces 34,560 rows per day. A local PostgreSQL sample with both indexes occupied about 29 MB for that many deliveries. Allow additional room for WAL, other tables, vacuum, images and backups. Keep every sequence available. A client requesting the entire history after weeks can use hundreds of megabytes of transfer. Fresh browser visits request only the active game. Check disk and network usage daily.

The [public measurements](README.md#phase-11-final-deployment) cover 50 concurrent clients from one external workstation. The final 12-tick sample received all 600 events with a 198 ms maximum upper bound. The 1,323 ms interval across the API replacement measures successive recorded deliveries. It does not establish continuous HTTP availability. The single host paused delivery during a controlled reboot. Persisted sequence numbers let clients catch up when service resumed. At 100,000 spectators, fan-out on one event loop, connection memory, network bandwidth and simultaneous recovery reads would need remeasurement and a different deployment. At roughly 0.5 KB per event that is about 50 MB per tick before framing and other traffic. A future design would keep one authoritative writer, distribute committed events to multiple socket workers and retain the database cursor for gap recovery. Neither distributed fan-out nor failover is implemented.
