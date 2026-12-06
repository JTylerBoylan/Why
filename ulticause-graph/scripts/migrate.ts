// Applies all migrations in lib/db/migrations (getDb migrates on open).
import { closeDb, getDb } from "../lib/db/client";
import { config } from "../lib/config";

await getDb();
console.log(`Migrations applied to ${config.databaseUrl}`);
await closeDb();
