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

export function createApp(databaseReady: () => Promise<void>) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/api/ready", async (_req, res) => {
    try {
      await databaseReady();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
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
