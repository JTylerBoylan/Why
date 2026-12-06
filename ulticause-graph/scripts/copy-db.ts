// Copies every row from one database to another, e.g. from the PGlite data
// folder to the Docker Postgres. The target is migrated first and must be empty;
// the source is only read.
// Usage: npm run db:copy -- <from> <to>
//   e.g. npm run db:copy -- pglite:./.data/pglite postgres://ulticause:ulticause@localhost:5432/ulticause
import path from "node:path";

type Query = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
type Conn = { query: Query; close: () => Promise<void> };

// Parents before children, so foreign keys hold at every insert.
const TABLES = ["users", "statements", "statement_aliases", "edges", "sessions", "turns", "edge_flags"];
const migrationsFolder = path.join(process.cwd(), "lib", "db", "migrations");

async function connect(url: string): Promise<Conn> {
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    // One client, not a pool, so begin/commit wrap every insert.
    const { Client } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const client = new Client({ connectionString: url });
    await client.connect();
    await migrate(drizzle(client), { migrationsFolder });
    return { query: (t, p) => client.query(t, p as unknown[]), close: () => client.end() };
  }
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { vector } = await import("@electric-sql/pglite-pgvector");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const client = new PGlite(url.slice("pglite:".length), { extensions: { vector } });
    await migrate(drizzle(client), { migrationsFolder });
    return {
      query: async (t, p) => ({ rows: (await client.query<Record<string, unknown>>(t, p as unknown[])).rows }),
      close: () => client.close(),
    };
  }
  throw new Error(`expected postgres://… or pglite:<dir>, got "${url}"`);
}

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error("Usage: npm run db:copy -- <from> <to>");
  process.exit(1);
}

const source = await connect(from);
const target = await connect(to);
try {
  for (const t of TABLES) {
    const { rows } = await target.query(`select count(*)::int as n from ${t}`);
    if ((rows[0].n as number) > 0) throw new Error(`target table ${t} is not empty; copy only into a fresh database`);
  }

  await target.query("begin");
  for (const table of TABLES) {
    // Vectors travel as text ('[0.1,…]'); everything else as is.
    const cols = (
      await source.query(
        `select column_name, udt_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position`,
        [table],
      )
    ).rows as { column_name: string; udt_name: string }[];
    const select = cols.map((c) => (c.udt_name === "vector" ? `"${c.column_name}"::text as "${c.column_name}"` : `"${c.column_name}"`));
    const { rows } = await source.query(`select ${select.join(", ")} from ${table}`);
    for (const row of rows) {
      const values = cols.map((c) => {
        const v = row[c.column_name];
        return c.udt_name === "jsonb" || c.udt_name === "json" ? (v == null ? null : JSON.stringify(v)) : v;
      });
      const placeholders = cols.map((c, i) => `$${i + 1}::${c.udt_name === "vector" ? "vector" : c.udt_name}`);
      await target.query(
        `insert into ${table} (${cols.map((c) => `"${c.column_name}"`).join(", ")}) values (${placeholders.join(", ")})`,
        values,
      );
    }
    console.log(`${table}: ${rows.length}`);
  }
  await target.query("commit");
  console.log("Done.");
} catch (err) {
  await target.query("rollback").catch(() => {});
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await source.close();
  await target.close();
}
