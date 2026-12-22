import { createAdmin } from "./auth.ts";
import { database, migrate } from "./db/database.ts";

const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!DATABASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD)
  throw Error("Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD");
const pool = database(DATABASE_URL);
try {
  await migrate(pool);
  await createAdmin(pool, ADMIN_EMAIL, ADMIN_PASSWORD);
  console.log("Created admin");
} catch {
  console.error(
    "Admin creation failed. Check the database, credentials and email availability.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
