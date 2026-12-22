import { readdir, readFile } from "node:fs/promises";
import { Pool, type PoolClient } from "pg";

export function database(url: string) {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
    max: 8,
  });
  pool.on("error", () => console.error("Idle database connection lost"));
  return pool;
}
export type Database = ReturnType<typeof database>;

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function migrate(pool: Pool) {
  const folder = new URL("../../migrations/", import.meta.url);
  const files = (await readdir(folder))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  await transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(814205)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())",
    );
    for (const name of files) {
      const applied = await client.query(
        "SELECT 1 FROM migrations WHERE name=$1",
        [name],
      );
      if (applied.rowCount) continue;
      await client.query(await readFile(new URL(name, folder), "utf8"));
      await client.query("INSERT INTO migrations(name) VALUES($1)", [name]);
    }
  });
}
