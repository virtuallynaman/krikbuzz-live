# Architecture

```mermaid
flowchart LR
  Browser --> Proxy[Same-origin proxy]
  Proxy --> React[React assets]
  Proxy --> Node[Express and ws]
  Node --> DB[(PostgreSQL)]
  Simulator -. planned .-> Node
  Node -. planned .-> AI[Inference provider]
```

Vite supplies the development proxy. Production is planned as one Node process behind Caddy with a private PostgreSQL container. This keeps fan-out local while making the VM a single point of failure. Liveness is independent of database readiness.

## Planned data model and delivery

Each demo game has its own innings and predictions. A match owns a permanent sequence counter. The simulator locks that row, writes a delivery unique on match and sequence, updates score and settles completed overs in one transaction. Fan predictions use the same lock and a unique key on fan, game, innings and over.

Broadcast after commit. During replay, buffer live arrivals, read a committed boundary, replay through that boundary, then drain newer events in order. Application restarts require clients to reconnect from the last applied sequence. This is a design, not yet implemented.

## Planned AI boundaries

Generate multiple candidate lines from each scheduled delivery's cricket facts alone. Store vetted lines in PostgreSQL by canonical delivery facts and prompt version. Require coverage before adding a seeded game to the rotation. Persist the chosen variant per ball so replay is stable. Refill missing variants asynchronously and retain the last fully covered game for provider outages. Never wait on inference in the live delivery transaction.

For questions, map user text to a supported intent and run parameterized queries. Format numbers from the resulting rows. Reject unsupported intents. For chat, rate-limit before classification and publish only approved messages.
