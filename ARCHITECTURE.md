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
- Rosters live in TypeScript for this fixed demo. The eight-game rotation is deterministic from game id, innings and delivery count. Storing each delivery still matters for historical accuracy after code changes. Account, prediction, chat and AI storage will be migrated with those features.

## Scoring and simulator

The pure scoring function returns the next state and the event, including the batter and bowler before the delivery. Each innings lasts up to 30 legal balls or ten wickets. A chase ends once the target is reached. The final delivery retains the completed innings score until the next tick. Run rate uses runs times six divided by legal balls and displays zero before the first legal ball.

The demo models bat runs, single wides, no-balls with optional bat runs, free hits and bowled dismissals. It omits byes, run-outs and other dismissal types. Wides and no-balls advance sequence but keep the same delivery number. A no-ball penalty winning the chase is credited alone. Odd bat runs swap ends, as does completing an over.

One process owns the 2.5 s timer. Ticks never overlap. Each locks the match row, reads the latest state, computes the next delivery, updates game, innings and counter and inserts the event on one database connection. A rollback leaves the sequence available. Publish only after commit. If commit outcome is uncertain, disconnect fans so they re-read from their cursor. A restart resumes from the latest commit without manufacturing deliveries for downtime. Only run one server instance. Row locking prevents conflicting writes but cannot coordinate multiple clocks or hubs.

Future predictions should lock the same match row, use a unique key on fan, game, innings and over, and settle within this transaction.

## Ordered replay

Register the socket in buffering mode before reading the committed upper bound. Stream indexed pages of 256 events up to that bound. A delivery committed during registration may be present in both history and the queue. Skip sequences already sent, close on a gap and drain the queue synchronously before switching to live. Replay pauses when the socket has over 256 KiB queued. Disconnect very slow consumers rather than growing memory without bound. Heartbeats remove dead sockets.

The client starts just before the latest twelve deliveries. It advances its cursor only on a contiguous ball and reconnects from that cursor on a gap, close or ten seconds without data. It retains the current score during recovery. A full page reload fetches a fresh recent window. Replay is guaranteed by the stored history for a valid cursor, not by WebSocket transport alone.

## Planned AI boundaries

Cloudflare Gemma 4 26B is the approved initial model for all three tasks. Recheck latency after deployment.

Generate multiple candidate lines from each scheduled delivery's cricket facts alone. Store vetted lines in PostgreSQL by canonical delivery facts and prompt version. Require coverage before adding a seeded game to the rotation. Persist the chosen variant per ball so replay is stable. Refill missing variants asynchronously and retain the last fully covered game for provider outages. Never wait on inference in the live delivery transaction.

For questions, map user text to a supported intent and run parameterized queries. Format numbers from the resulting rows. Reject unsupported intents. For chat, rate-limit before classification and publish only approved messages.
