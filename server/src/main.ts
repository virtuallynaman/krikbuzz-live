import { recoverSummary } from "./ai/summary.ts";
import { configurePush } from "./push.ts";
import { Commentary, startRefill } from "./ai/commentary.ts";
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
const bank = new Commentary();
const { server, hub, step, finishRecaps } = createApp(
  pool,
  undefined,
  infer,
  bank.select,
  process.env.BEHIND_CADDY === "true",
  { push: configurePush(process.env), summaries: true },
);
const recovery = recoverSummary(pool, config ? infer : undefined).catch(() =>
  console.warn("Recap recovery unavailable."),
);
let stopRefill: (() => void) | undefined;
let closing = false;
void bank
  .load(pool)
  .then(() => {
    if (config && !closing) stopRefill = startRefill(bank, pool, infer);
  })
  .catch(() => console.warn("Serving bundled commentary. Cache unavailable."));
const port = Number(process.env.PORT ?? 3000);
let stop: (() => void) | undefined;
server.listen(port, process.env.HOST ?? "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("Listening on port", address.port);
  stop = startSimulator(step);
});
function shutdown() {
  closing = true;
  stopRefill?.();
  stop?.();
  for (const client of hub.clients) client.terminate();
  server.close(async () => {
    await Promise.all([recovery, finishRecaps()]);
    await pool.end();
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
