// Step 3 of dedup: exact and nearest-neighbor search over statements and aliases.
import { sql } from "drizzle-orm";
import { rows, vectorLiteral, type Db } from "../db/client";
import { exactKey } from "./normalize";
import type { Neighbor } from "./decide";

/** Exact (case/punctuation-insensitive) match against statements and aliases. */
export async function findExact(db: Db, text: string): Promise<Neighbor | null> {
  const key = exactKey(text);
  const found = await rows<{ statement_id: string; text: string }>(
    db,
    sql`
      select s.id as statement_id, s.text
        from statements s
       where s.status = 'active'
         and regexp_replace(lower(s.text), '[.!?]+$', '') = ${key}
      union all
      select coalesce(s.merged_into, s.id) as statement_id, a.text
        from statement_aliases a
        join statements s on s.id = a.statement_id
       where regexp_replace(lower(a.text), '[.!?]+$', '') = ${key}
      limit 1`,
  );
  return found[0] ? { statementId: found[0].statement_id, text: found[0].text, similarity: 1 } : null;
}

/** Nearest neighbors by cosine similarity among active statements and aliases. */
export async function findNearest(db: Db, embedding: number[], k: number): Promise<Neighbor[]> {
  const v = vectorLiteral(embedding);
  const found = await rows<{ statement_id: string; text: string; similarity: number }>(
    db,
    sql`
      select * from (
        (select s.id as statement_id, s.text, 1 - (s.embedding <=> ${v}) as similarity
           from statements s
          where s.status = 'active' and s.embedding is not null
          order by s.embedding <=> ${v}
          limit ${k})
        union all
        (select s.id as statement_id, a.text, 1 - (a.embedding <=> ${v}) as similarity
           from statement_aliases a
           join statements s on s.id = a.statement_id and s.status = 'active'
          where a.embedding is not null
          order by a.embedding <=> ${v}
          limit ${k})
      ) n
      order by similarity desc
      limit ${k * 2}`,
  );
  return found.map((r) => ({ statementId: r.statement_id, text: r.text, similarity: Number(r.similarity) }));
}
