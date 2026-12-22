import { it, expect, afterEach } from "vitest";
import { once } from "node:events";
import { database } from "../server/src/db/database.ts";
import { createApp } from "../server/src/app.ts";

const { server, hub } = createApp(
  database("postgresql://127.0.0.1:1/unavailable"),
);
async function start() {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  return "127.0.0.1:" + address.port;
}
afterEach(async () => {
  for (const client of hub.clients) client.terminate();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
it("keeps exact liveness separate from database availability", async () => {
  const base = "http://" + (await start());
  const health = await fetch(base + "/api/health");
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  const ready = await fetch(base + "/api/ready");
  expect(ready.status).toBe(503);
  expect(await ready.json()).toEqual({ status: "unavailable" });
});
it("accepts the native WebSocket handshake for demo", async () => {
  const socket = new WebSocket(
    "ws://" + (await start()) + "/ws?matchId=demo&since=0",
  );
  await once(socket, "open");
  expect(hub.clients.size).toBe(1);
  socket.close();
  await once(socket, "close");
});
it("rejects malformed cursors", async () => {
  const socket = new WebSocket(
    "ws://" + (await start()) + "/ws?matchId=demo&since=-1",
  );
  await once(socket, "error");
  expect(hub.clients.size).toBe(0);
});
