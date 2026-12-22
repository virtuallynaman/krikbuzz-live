# Architecture

```mermaid
flowchart LR
  Browser --> Proxy[Same-origin proxy]
  Proxy --> React[React assets]
  Proxy --> Node[Express and ws]
  Node --> DB[(PostgreSQL)]
  Simulator --> Node
  Node -. planned .-> AI[Inference provider]
```

Vite supplies the development proxy. Production is planned as one Node process behind Caddy with a private PostgreSQL container. This keeps fan-out local while making the VM a single point of failure. Liveness is independent of database readiness.

## Match state

`server/migrations` contains ordered SQL migrations. The server takes a transaction-scoped advisory lock, checks the migrations table and applies pending files before listening. Keep this directory alongside the server build.

- `matches` owns the sequence counter and current game and innings pointer. Every loop uses the same public id, `demo`.
- `games` records one two-innings contest and its outcome. `innings` holds the latest scoring state for each side, including batter positions, free hit, target and count of all deliveries.
- `balls` stores the complete JSON event as sent, unique by match and sequence. The foreign key to innings uses generated game and innings columns. Indexed ordered reads support replay and game-specific queries. The primary key and event must agree. Events are append-only in the application.
- Rosters live in TypeScript for this fixed demo. The eight-game rotation is deterministic from game id, innings and delivery count. Storing each delivery still matters for historical accuracy after code changes. Chat and AI storage will be migrated with those features.

## Scoring and simulator

The pure scoring function returns the next state and the event, including the batter and bowler before the delivery. Each innings lasts up to 30 legal balls or ten wickets. A chase ends once the target is reached. The final delivery retains the completed innings score until the next tick. Run rate uses runs times six divided by legal balls and displays zero before the first legal ball.

The demo models bat runs, single wides, no-balls with optional bat runs, free hits and bowled dismissals. It omits byes, run-outs and other dismissal types. Wides and no-balls advance sequence but keep the same delivery number. A no-ball penalty winning the chase is credited alone. Odd bat runs swap ends, as does completing an over.

One process owns the 2.5 s timer. Ticks never overlap. Each locks the match row, reads the latest state, computes the next delivery, updates game, innings and counter and inserts the event on one database connection. A rollback leaves the sequence available. Publish only after commit. If commit outcome is uncertain, disconnect fans so they re-read from their cursor. A restart resumes from the latest commit without manufacturing deliveries for downtime. Only run one server instance. Row locking prevents conflicting writes but cannot coordinate multiple clocks or hubs.

## Identity and simulation controls

The public signup schema only accepts name, email and password. Normalize email before the unique database insert. Store salted Argon2id hashes. Login verifies the password and signs a 12-hour HS256 JWT. Middleware verifies the signature, issuer, subject and expiry, then looks up the current account and role. A deleted account or a demotion therefore takes effect on the next request. Admin creation runs outside the API and refuses existing emails.

The client restores the bearer token from tab-scoped session storage and fetches the current user. Signing out clears the local token. An already copied token remains valid until expiry unless the account disappears or the key changes. The login and signup routes share an in-memory 30-attempt limit per minute per source IP. Review trusted proxy settings before putting the server behind Caddy so unrelated visitors do not share a limiter.

Admin simulation and the timer share one queue from transaction start through publication. A manual step adds exactly one generated delivery. It does not override game facts, reset the timer or start another loop.

## Prediction transactions

The prediction writer takes the same match row lock as the simulator and reads the last committed event after obtaining that lock. The latest delivery's over is authoritative even if its first ball was a wide or no-ball. When the prediction wins the race it can commit before play starts. When the simulator wins, the request sees the new over and fails. A composite primary key on match, game, innings, over and user also makes parallel duplicate submissions impossible.

The final over of an innings opens the next innings' first over. During the last over of a chase or after an early finish, the next game's first over is open. Accordingly a prediction refers to a match and a numbered game that may not have its first ball yet. The browser sends the optional target game in the X-Game-Id header. An unchanged three-field API request refers to the server's current target. Without a game identifier a client cannot distinguish a stale request for the same innings and over in a later loop.

On over completion or an innings ending, sum all team runs in that over including the delivery just inserted. Award 10, 3 or 0 for distance zero, one or two between ordered buckets. A partial over counts its actual total. A future over skipped by a chase or all-out is void. Pending and void choices have null points. A scored miss has zero. A settlement error rolls back the prediction changes, state, delivery and match cursor together.

The public leaderboard aggregates scored predictions for the active game. It sorts by descending points, then display name and id. The server sends a separate leaderboard snapshot after the committed ball on settlement and game changes. During replay each socket keeps only the newest pending snapshot. The client refetches on reconnection and uses throughSeq to ignore stale HTTP responses. Only ball events move the replay cursor.

## Ordered replay

Register the socket in buffering mode before reading the committed upper bound. Stream indexed pages of 256 events up to that bound. A delivery committed during registration may be present in both history and the queue. Skip sequences already sent, close on a gap and drain the queue synchronously before switching to live. Replay pauses when the socket has over 256 KiB queued. Disconnect very slow consumers rather than growing memory without bound. Heartbeats remove dead sockets.

The client starts just before the latest twelve deliveries. It advances its cursor only on a contiguous ball and reconnects from that cursor on a gap, close or ten seconds without data. It retains the current score during recovery. A full page reload fetches a fresh recent window. Replay is guaranteed by the stored history for a valid cursor, not by WebSocket transport alone.

## Planned AI boundaries

Cloudflare Gemma 4 26B is the approved initial model for all three tasks. Recheck latency after deployment.

Generate multiple candidate lines from each scheduled delivery's cricket facts alone. Store vetted lines in PostgreSQL by canonical delivery facts and prompt version. Require coverage before adding a seeded game to the rotation. Persist the chosen variant per ball so replay is stable. Refill missing variants asynchronously and retain the last fully covered game for provider outages. Never wait on inference in the live delivery transaction.

For questions, map user text to a supported intent and run parameterized queries. Format numbers from the resulting rows. Reject unsupported intents. For chat, rate-limit before classification and publish only approved messages.
