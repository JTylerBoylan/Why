// Distances to the roots (ulticauses), used to steer chains toward them.
import { sql } from "drizzle-orm";
import { rows, type Db } from "../db/client";

/** How far a why-chain may look for a root. */
const MAX_STEPS = 12;

/**
 * Steps from each statement down to the nearest ulticause, following picked
 * edges in the "why" direction (effect → cause). 0 means it is a root.
 * Statements with no known route are left out.
 */
export async function stepsToRoot(db: Db, ids: string[]): Promise<Map<string, number>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const idArray = sql`array[${sql.join(unique.map((i) => sql`${i}`), sql`, `)}]::uuid[]`;
  const found = await rows<{ id: string; steps: number }>(
    db,
    sql`
      with recursive down(id, steps) as (
        select s.id, 0 from statements s where s.is_ulticause and s.status = 'active'
        union
        select e.effect_id, d.steps + 1
          from edges e join down d on e.cause_id = d.id
         where e.pick_count > 0 and d.steps < ${MAX_STEPS}
      )
      select id, min(steps)::int as steps from down where id = any(${idArray}) group by id`,
  );
  return new Map(found.map((r) => [r.id, r.steps]));
}

/** Statements similar to `statementId` that already have a route to a root. */
export async function nearbyRooted(db: Db, statementId: string, limit = 6) {
  return rows<{ id: string; text: string; steps_to_root: number }>(
    db,
    sql`
      with recursive down(id, steps) as (
        select s.id, 0 from statements s where s.is_ulticause and s.status = 'active'
        union
        select e.effect_id, d.steps + 1
          from edges e join down d on e.cause_id = d.id
         where e.pick_count > 0 and d.steps < ${MAX_STEPS}
      ),
      rooted as (select id, min(steps)::int as steps from down group by id)
      select s.id, s.text, r.steps as steps_to_root
        from rooted r
        join statements s on s.id = r.id and s.status = 'active' and s.embedding is not null
        join statements cur on cur.id = ${statementId}::uuid and cur.embedding is not null
       where s.id <> cur.id
         and 1 - (s.embedding <=> cur.embedding) > 0.3
       order by s.embedding <=> cur.embedding
       limit ${limit}`,
  );
}

/** The roots in the graph: known kinds first, then unknown ones. */
export async function knownRoots(db: Db, limit = 12) {
  return rows<{ id: string; text: string; kind: "physical_axiom" | "logical_truth" | "theological" | "unknown" }>(
    db,
    sql`
      select s.id, s.text, coalesce(s.ulticause_kind, 'unknown') as kind
        from statements s
       where s.is_ulticause and s.status = 'active'
       order by (coalesce(s.ulticause_kind, 'unknown') = 'unknown'), s.created_at
       limit ${limit}`,
  );
}
