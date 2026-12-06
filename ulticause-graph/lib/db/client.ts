// One database handle for the whole process. Uses node-postgres for a
// postgres:// URL and PGlite (in-process Postgres + pgvector) otherwise.
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { config } from "../config";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

type Handle = { db: Db; close: () => Promise<void> };

// Resolved from the project root so it works both from scripts and from the
// bundled Next.js server.
const migrationsFolder = process.env.MIGRATIONS_DIR || path.join(process.cwd(), "lib", "db", "migrations");

const globalForDb = globalThis as unknown as { __ulticauseDb?: Promise<Handle> };

async function open(url: string): Promise<Handle> {
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: url });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder });
    return { db: db as unknown as Db, close: () => pool.end() };
  }
  if (!url.startsWith("pglite:")) {
    throw new Error(`DATABASE_URL must start with postgres:// or pglite:, got "${url}"`);
  }
  const target = url.slice("pglite:".length);
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (target !== "memory" && target !== "") {
    const fs = await import("node:fs");
    fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  }
  const client =
    target === "memory" || target === ""
      ? new PGlite({ extensions: { vector } })
      : new PGlite(target, { extensions: { vector } });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return { db: db as unknown as Db, close: () => client.close() };
}

/** Opens (and migrates) the database on first use. */
export function getDb(): Promise<Db> {
  if (!globalForDb.__ulticauseDb) {
    globalForDb.__ulticauseDb = open(config.databaseUrl).catch((err) => {
      globalForDb.__ulticauseDb = undefined;
      throw err;
    });
  }
  return globalForDb.__ulticauseDb.then((h) => h.db);
}

export async function closeDb(): Promise<void> {
  const handle = globalForDb.__ulticauseDb;
  globalForDb.__ulticauseDb = undefined;
  if (handle) await (await handle).close();
}

/** Runs raw SQL and returns its rows; both drivers expose `.rows`. */
export async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown as { rows: T[] };
  return result.rows;
}

export function vectorLiteral(v: number[]): SQL {
  return sql`${`[${v.join(",")}]`}::vector`;
}
