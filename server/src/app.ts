import { registerSummary, summarize } from "./ai/summary.ts";
import { notifyWicket, registerPush, type Push } from "./push.ts";
import type { SelectLine } from "./ai/commentary.ts";
import { registerAsk } from "./ai/ask.ts";
import { registerChat } from "./chat.ts";
import type { Infer } from "./ai/provider.ts";
import { registerPredictions } from "./prediction-routes.ts";
import { registerAuth, role, signingKey } from "./auth.ts";
import { createStepper } from "./simulator.ts";
import { once } from "node:events";
import type { Database } from "./db/database.ts";
import { Stream } from "./realtime.ts";
import { listMatches, boundary, history, type Ball } from "./db/matches.ts";
import { createServer } from "node:http";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";

const subscription = z.object({
  matchId: z.literal("demo"),
  since: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().nonnegative())
    .optional(),
});

export function createApp(
  pool: Database,
  key = signingKey(process.env.JWT_SECRET),
  infer: Infer = async () => {
    throw Error("AI disabled");
  },
  select?: SelectLine,
  behindCaddy = false,
  options: { push?: Push; summaries?: boolean } = {},
) {
  const app = express();
  // Production has exactly one ingress. Caddy replaces client-supplied X-Forwarded-For.
  if (behindCaddy) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.set("etag", false);
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/api/ready", async (_req, res) => {
    try {
      const demo = (await listMatches(pool)).find((m) => m.id === "demo");
      const last = demo?.lastBall?.recordedAt;
      if (!Number.isFinite(last) || Date.now() - last > 10000)
        throw Error("Waiting for the simulator");
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  app.get("/api/matches", async (req, res) => {
    res.json({
      matches: await listMatches(pool, req.query.include === "gameStart"),
    });
  });
  app.get("/api/matches/:id/balls", async (req, res) => {
    const parsed = subscription.shape.since.safeParse(req.query.since);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid cursor" });
      return;
    }
    const id = req.params.id;
    const end = await boundary(pool, id);
    if (end === undefined) {
      res.status(404).json({ error: "Unknown match" });
      return;
    }
    const since = parsed.data ?? 0;
    const abort = new AbortController();
    res.once("close", () => abort.abort());
    res.type("json");
    res.write('{"balls":[');
    for await (const event of history(pool, id, since, end)) {
      if (res.destroyed) return;
      if (
        !res.write((event.seq === since + 1 ? "" : ",") + JSON.stringify(event))
      ) {
        await once(res, "drain", { signal: abort.signal });
      }
    }
    res.end("]}");
  });
  app.use(express.json({ limit: "8kb" }));
  const authenticate = registerAuth(app, pool, key);
  registerPredictions(app, pool, authenticate);
  registerSummary(app, pool);
  registerPush(app, pool, options.push);
  registerAsk(app, pool, infer);
  registerChat(app, pool, authenticate, infer, (message) => {
    for (const stream of streams.values()) stream.chat(message);
  });
  const step = createStepper(
    pool,
    publish,
    (board) => {
      for (const stream of streams.values()) stream.board(board);
    },
    () => {
      // A failed commit can have an unknown outcome. Reconnect from the last applied cursor.
      for (const ws of hub.clients) ws.close(1011, "Reconnect for recovery");
    },
    select,
  );
  app.post(
    "/api/matches/:id/simulate",
    authenticate,
    role("admin"),
    async (req, res) => {
      if (req.params.id !== "demo") {
        res.status(404).json({ error: "Unknown match" });
        return;
      }
      res.json({ ball: await step() });
    },
  );
  const errors: express.ErrorRequestHandler = (_err, _req, res, _next) => {
    if (res.headersSent) res.destroy();
    else if (_err.status >= 400 && _err.status < 500)
      res.status(_err.status).json({ error: "Invalid request body." });
    else res.status(503).json({ error: "Match data unavailable" });
  };
  app.use(errors);
  const server = createServer(app);
  const hub = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const streams = new Map<WebSocket, Stream>();
  const waitingForPong = new Set<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of streams.keys()) {
      if (waitingForPong.has(ws)) ws.terminate();
      else {
        waitingForPong.add(ws);
        ws.ping();
      }
    }
  }, 25000);
  heartbeat.unref();
  server.once("close", () => clearInterval(heartbeat));

  server.on("upgrade", (req, socket, head) => {
    const url = URL.parse(req.url ?? "", "http://localhost");
    const parsed = subscription.safeParse(
      url && Object.fromEntries(url.searchParams),
    );
    if (
      !url ||
      url.pathname !== "/ws" ||
      !parsed.success ||
      url.searchParams.getAll("since").length > 1 ||
      url.searchParams.getAll("matchId").length !== 1
    ) {
      socket.on("error", () => socket.destroy());
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      return;
    }
    const { matchId, since } = parsed.data;
    hub.handleUpgrade(req, socket, head, (ws) => {
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => waitingForPong.delete(ws));
      ws.once("close", () => {
        streams.delete(ws);
        waitingForPong.delete(ws);
      });
      const stream = new Stream(ws, since, matchId);
      // Register synchronously, before reading the committed watermark.
      streams.set(ws, stream);
      if (since !== undefined) {
        void boundary(pool, matchId)
          .then((end) => {
            if (end === undefined || since > end) {
              ws.close(1008, "Invalid history cursor");
              return;
            }
            return stream.replay(history(pool, matchId, since, end));
          })
          .catch(() => ws.close(1011, "Replay unavailable"));
      }
    });
  });
  const recaps = new Set<Promise<void>>();
  function publish(ball: Ball) {
    for (const stream of streams.values()) stream.publish(ball);
    if (options.summaries && ball.inningsEnded) {
      const job = summarize(pool, infer, ball).catch(() =>
        console.warn("Innings recap unavailable."),
      );
      recaps.add(job);
      void job.then(() => recaps.delete(job));
    }
    if (options.push && ball.wicket)
      void notifyWicket(pool, options.push, ball).catch(() =>
        console.warn("Wicket alerts unavailable."),
      );
  }
  return {
    server,
    hub,
    publish,
    step,
    finishRecaps: () => Promise.all(recaps),
  };
}
