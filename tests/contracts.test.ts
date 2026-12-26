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
  const socket = new WebSocket("ws://" + (await start()) + "/ws?matchId=demo");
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

it("uses only the closest forwarded address behind the single trusted proxy", async () => {
  const pool = database("postgresql://127.0.0.1:1/unavailable");
  const { server: proxied } = createApp(
    pool,
    undefined,
    undefined,
    undefined,
    true,
  );
  proxied.listen(0, "127.0.0.1");
  await once(proxied, "listening");
  try {
    const address = proxied.address();
    if (!address || typeof address === "string") throw Error();
    for (const route of ["/auth/login", "/matches/demo/ask"]) {
      const remaining = async (ip: string) => {
        const res = await fetch(
          "http://127.0.0.1:" + address.port + "/api" + route,
          {
            method: "POST",
            headers: { "X-Forwarded-For": ip },
          },
        );
        expect(res.status).toBe(400);
        expect(res.headers.get("cache-control")).toBe("no-store");
        return res.headers.get("ratelimit-remaining");
      };
      expect(await remaining("192.0.2.1")).toBe("29");
      expect(await remaining("192.0.2.2, 192.0.2.1")).toBe("28");
      expect(await remaining("192.0.2.2")).toBe("29");
    }
  } finally {
    proxied.close();
    await pool.end();
  }
});
