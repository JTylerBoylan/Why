// Text and similarity search over statements (and their aliases).
import { sql } from "drizzle-orm";
import { rows, type Db } from "./db/client";
import { embedOne } from "./dedup/embed";
import { findNearest } from "./dedup/search";

export type SearchResult = {
  id: string;
  text: string;
  isUlticause: boolean;
  ulticauseKind: string | null;
  similarity: number | null;
  textMatch: boolean;
};

export async function searchStatements(db: Db, q: string, limit = 10): Promise<SearchResult[]> {
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const textHits = await rows<{ id: string; text: string; isUlticause: boolean; ulticauseKind: string | null }>(
    db,
    sql`select distinct on (s.id) s.id, s.text, s.is_ulticause as "isUlticause", s.ulticause_kind as "ulticauseKind"
          from statements s left join statement_aliases a on a.statement_id = s.id
         where s.status = 'active' and (s.text ilike ${like} or a.text ilike ${like})
         limit ${limit}`,
  );
  const nearest = await findNearest(db, await embedOne(q), limit);

  const byId = new Map<string, SearchResult>();
  for (const t of textHits) byId.set(t.id, { ...t, similarity: null, textMatch: true });
  const missing = nearest.filter((n) => !byId.has(n.statementId)).map((n) => n.statementId);
  const meta = missing.length
    ? await rows<{ id: string; text: string; isUlticause: boolean; ulticauseKind: string | null }>(
        db,
        sql`select s.id, s.text, s.is_ulticause as "isUlticause", s.ulticause_kind as "ulticauseKind"
              from statements s where s.id = any(array[${sql.join(missing.map((m) => sql`${m}`), sql`, `)}]::uuid[])`,
      )
    : [];
  for (const n of nearest) {
    const existing = byId.get(n.statementId);
    if (existing) {
      existing.similarity = Math.max(existing.similarity ?? 0, n.similarity);
      continue;
    }
    const m = meta.find((x) => x.id === n.statementId);
    if (m) byId.set(n.statementId, { ...m, similarity: n.similarity, textMatch: false });
  }
  return [...byId.values()]
    .sort((a, b) => Number(b.textMatch) - Number(a.textMatch) || (b.similarity ?? 0) - (a.similarity ?? 0))
    .slice(0, limit);
}
