import { cloudflare, createInference } from "./ai/provider.ts";
import { createApp } from "./app.ts";
import { database, migrate } from "./db/database.ts";
import { startSimulator } from "./simulator.ts";

if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
const pool = database(process.env.DATABASE_URL);
try {
  await migrate(pool);
} catch {
  await pool.end();
  throw Error("Database migration failed");
}
const config = cloudflare(process.env);
if (!config) console.warn("Workers AI disabled. Chat posting unavailable.");
const infer = createInference(pool, config);
const { server, hub, step } = createApp(pool, undefined, infer);
const port = Number(process.env.PORT ?? 3000);
let stop: (() => void) | undefined;
server.listen(port, process.env.HOST ?? "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("Listening on port", address.port);
  stop = startSimulator(step);
});
function shutdown() {
  stop?.();
  for (const client of hub.clients) client.terminate();
  server.close(() => void pool.end());
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
