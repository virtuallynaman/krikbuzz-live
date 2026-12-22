import { Pool } from "pg";
import { createApp } from "./app.ts";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  max: 8,
});
pool.on("error", () => console.error("Idle database connection lost"));
const { server, hub } = createApp(async () => {
  await pool.query("SELECT 1");
});
const port = Number(process.env.PORT ?? 3000);
server.listen(port, process.env.HOST ?? "127.0.0.1", () =>
  console.log("Listening on port", port),
);

function shutdown() {
  for (const client of hub.clients) client.terminate();
  server.close(() => void pool.end());
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
