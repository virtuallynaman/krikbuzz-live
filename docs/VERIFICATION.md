# Krikbuzz Live verification

[Architecture](../ARCHITECTURE.md) · [Deployment and monitoring](../DEPLOYMENT.md#acceptance-and-monitoring) · [Provider benchmarks](../benchmark/README.md)

These results describe tests performed through December 27, 2026. The final public application release was `cd1083a`. I distinguish automated checks on the public deployment, local tests with disposable data and my own device testing below. The timings are observations from specific runs.

## Public deployment

### Realtime delivery and replay

The [external verifier](../tests/verify-fanout.ts) opened 50 native WSS connections from one workstation to the Mumbai deployment. All 50 clients received every delivery from sequence 33,474 through 33,485. Each payload matched the corresponding stored HTTP event.

| Measurement | Result |
| --- | ---: |
| Expected and actual receipts | 50 × 12 = 600 of 600 |
| Largest upper bound from database commit to receipt | 198 ms |
| Longest interval between consecutive simulated deliveries | 2,501 ms |
| Reconnect from three deliveries behind | Three in order, then the next live ball |

The simulator interval measures how often play advances. Fan-out latency measures how quickly the same delivery reaches viewers. To avoid clock skew, the verifier also polls the uncached match listing. A request that still observed an earlier sequence must have started before the next commit. The elapsed time from that request’s start to a socket receipt includes polling delay and gives a conservative upper bound using one monotonic clock.

This method assumes fresh reads from one authoritative database. It measures socket receipt on a single external network. Rendering time, sustained traffic and viewers on other networks remain outside the sample. An earlier cross-machine timestamp test produced negative delays, so I discarded those timings.

To reproduce against your own HTTPS deployment, set `ORIGIN` to its origin without a trailing slash and run `node tests/verify-fanout.ts "$ORIGIN"`. The test reads public data and opens 50 concurrent sockets.

### Mandatory flows

| Area | What the production checks established |
| --- | --- |
| Health and assets | Exact health JSON, fresh-delivery readiness, HTTP redirect, trusted HTTPS, native WSS and all 15 client files matched expectations. The worker had a JavaScript MIME type and revalidation headers. |
| Authentication | Synthetic fan signup and login worked in isolated browser contexts. Anonymous simulation returned 401 and fan simulation returned 403. An authenticated admin advanced delivery 33,468, which matched stored history. |
| Scoring | An independent calculation checked 573 events across 19 innings segments, including 35 illegal deliveries. Runs, wickets, legal balls, over notation, run rate and one-line commentary matched. |
| Predictions | Three fans picked different buckets for the fourth over of game 555’s first innings. Duplicate and late picks returned 409. Six runs produced 3, 10 and 3 points. Stored picks, the HTTP leaderboard and both socket leaderboards agreed. A browser retained its locked pick on reload. |
| Chat | Six attempts from one account returned 201, 422, 201, 201, 201 and 429. The four accepted messages reached both subscribers and storage. The blocked and throttled messages did not. With 50 rows, PageDown held the visible message in place across an arrival. Home returned to the newest row. |
| Ask | The top scorer matched totals derived from bat runs across the current game. A question about a future winner received a refusal. |
| Responsive UI | Brave checked widths from 320 to 1,280 px, keyboard navigation, dialog dismissal, loading, a browser-induced lookup failure, automatic retry and score announcements. Six axe samples across desktop, predictions, chat, voice, offline and filtered commentary reported no violations. |

### Current-game history

At sequence 33,550 in game 556, the browser showed **39 deliveries** when expanded, **six boundaries** and **four wickets**. All seven over groups across the two innings matched the stored delivery order, markers and team totals, including an extra. With Wickets selected, the scoreboard and accessible announcement continued to follow live play through 33,552.

The upgrade test used the previous release, `0d0c09f`, which saved only 12 deliveries. A tab open during the actual upgrade received the reload prompt and retained its draft. The first cache check ran while both shells were present. To repeat the transition after deployment, the browser loaded the verified previous static files in an isolated context with live match data. The test removed that override before reconnecting to the public worker.

1. The previous client saved sequences 33,533–33,544. The replacement worker activated and removed the obsolete shell. The draft remained available until the user chose to reload.
2. The updated client requested events after 33,511. All 34 deliveries through 33,545 matched the stored game, including the original 12.
3. With browser networking disabled, the worker served the reload and all 34 deliveries remained available. Reconnection replayed 33,546–33,550 in order.
4. At 33,574, game 557 opened with one delivery, **All balls** selected and the over breakdown collapsed.

A separate open-tab test replayed 33,535–33,538 from cursor 33,534. An earlier browser test also restored the score after closing and restarting Brave offline.

### Highlights, notifications and speech

**Innings recap.** Game 556’s chase ended at 58/1 after 4.3 overs. The three displayed highlights matched the stored balls. Aditya scored 45 off the bat, over three brought 18 runs and the innings contained seven boundaries. All five recent AI-labelled summaries had equivalent earlier AI facts available for reuse. These results establish factual agreement without proving fresh inference. An earlier production check on game 374 verified a fresh selection against SQL and the browser. Two of the first seven summaries then used AI and five used local fallback.

**Web Push.** A disposable Firefox profile used automated permission and the real Mozilla Push service. Notifications matched wickets 33,505 and 33,530, recorded 62.499 seconds apart. Four intervening wickets left the first notification in place. Unsubscribe succeeded and the final database check found zero remaining subscriptions. An earlier test received a notification with the site tab closed and Firefox still running. Neither automated test establishes fully closed-app delivery on a phone.

**Voice.** Brave showed the microphone inside the question input, the listening indicator and the stop control. Denied microphone access preserved the draft. The test workstation had no synthesis voices and displayed the playback fallback. With simulated recognition and synthesis, the public client ignored a late callback after cancellation, accepted an editable transcript, submitted one real Ask request and passed the exact answer to playback.

### Physical-device checks

I personally tested the preceding public release on mobile and desktop. I verified offline PWA recovery, voice dictation, spoken answers, wicket notifications, prediction locking, chat moderation, rate limiting and reconnection. The final release changed the voice control, alert interval and history handling. Its production checks above used browser automation. I have not repeated the full physical-device pass on that release. Spoken screen-reader output and platform-specific installation behavior still need broader coverage.

## Local regression tests

Run these commands from the repository root after installing dependencies. The database suite uses a disposable Docker Compose project. Ordinary tests use controlled provider responses.

| Command | Result or coverage |
| --- | --- |
| `pnpm check` and `pnpm build` | Type checks and compiled builds passed. Formatting checks passed on changed source files. |
| `pnpm test` | 57 passed. Covers scoring, API contracts, replay races, filtering, snapshot validation, voice and AI guardrails. |
| `pnpm test:integration` | 30 passed, including one push validation test shared with the default run. Exercises real PostgreSQL, HTTP and WebSocket connections. |
| `pnpm test:integration features` | Focused accounts, authorization, locking, concurrent submissions and settlement checks. |
| `pnpm test:integration social` | Chat, moderation, Ask, inference failures and mixed traffic. |
| `pnpm test:integration bonus` | Alert eligibility, duplicate suppression, unsubscribe, three-highlight validation and budget limits. |

The full integration run included a dropped connection, a missing publication, a process restart, a truncated saved score, 16 concurrent prediction attempts, both transaction lock orders and settlement after a partial winning over. A simulated notification send was blocked at 59 seconds. At 60 seconds the same sequence remained suppressed and a newer wicket was eligible.

| Local run with 50 clients | Receipts | Maximum latency | Longest tick |
| --- | ---: | ---: | ---: |
| Final direct API test | 600/600 | 15 ms | 2,502 ms |
| Final mixed test with simulated AI and chat | 150/150 | 11 ms | 2,500 ms |
| Earlier local run with real Cloudflare moderation | 600/600 | 8 ms | 2,502 ms |

The local timing starts just before the final database insert. The mixed test covered three ticks with six pending inference calls and four chat broadcasts. Local results use a different timing method from the public upper bound.

Local browser checks covered 320–1,440 px, including both sides of the layout breakpoint. A mid-chase join recovered 57 deliveries. An offline reload retained 60 and reconnection replayed three. Five local axe samples found no violations. A separate worker test injected a push event through DevTools. The public Firefox check above independently exercised real delivery.

## Provider checks

The [benchmark report](../benchmark/README.md#runtime-verification-dec-25) records model comparisons, failures and real inference usage. In a local run with Cloudflare, six moderation cases passed and 300 of 600 live receipts overlapped inference. Earlier timeouts demonstrated that moderation can return 503. A simulated provider rate limit exercised cooldown and recovery. The full commentary refill was not benchmarked end to end.

Real inference is opt-in. Stop the development API, configure the three Cloudflare variables from [`.env.example`](../.env.example) and check shared free quota first. The [live AI verifier](../tests/live-ai.ts) creates disposable test data and uses the configured provider.

- `pnpm test:integration --live-ai` allows up to 15 calls.
- Append `--interactive` to skip generation and cap the run at 11 calls, or `--stream` for a focused run of up to eight calls.
- Append `--benchmark-env` to read the Cloudflare settings from a separate private `.env.benchmark`.

## Persistence and recovery

The final encrypted pre-deployment backup restored into isolated PostgreSQL with 33,361 contiguous deliveries and eight migrations. The application update retained the database container and volumes. The interval between deliveries across API replacement was 1,323 ms. A client replayed 61 deliveries from cursor 33,452 before receiving 33,514 live.

The final observation found contiguous history through 33,587. Across the 136 sampled events beginning at 33,452, no commentary was missing and no delivery interval exceeded three seconds. These checks do not establish continuous availability. An earlier controlled host reboot produced a 22.617-second gap before delivery recovered. [Deployment and recovery procedures](../DEPLOYMENT.md#backup-recovery-and-updates) cover operational checks.
