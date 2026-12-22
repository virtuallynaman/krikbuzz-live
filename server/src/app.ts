import { once } from "node:events";
import type { Database } from "./db/database.ts";
import { listMatches, boundary, history } from "./db/matches.ts";
import { createServer } from "node:http";
import express from "express";
import { WebSocketServer } from "ws";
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

export function createApp(pool: Database) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/api/ready", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  app.set("etag", false);
  app.use("/api/matches", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/matches", async (_req, res) => {
    res.json({ matches: await listMatches(pool) });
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
  const errors: express.ErrorRequestHandler = (_err, _req, res, _next) => {
    if (res.headersSent) res.destroy();
    else res.status(503).json({ error: "Match data unavailable" });
  };
  app.use(errors);
  const server = createServer(app);
  const hub = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on("upgrade", (req, socket, head) => {
    const url = URL.parse(req.url ?? "", "http://localhost");
    if (
      !url ||
      url.pathname !== "/ws" ||
      !subscription.safeParse(Object.fromEntries(url.searchParams)).success
    ) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      return;
    }
    hub.handleUpgrade(req, socket, head, (ws) => {
      ws.on("error", () => ws.terminate());
      hub.emit("connection", ws, req);
    });
  });
  return { server, hub };
}
