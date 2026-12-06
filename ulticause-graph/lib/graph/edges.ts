// Explains-edges point from cause to effect. Never deleted: merge or flag instead.
import { and, eq, sql } from "drizzle-orm";
import { rows, type Db } from "../db/client";
import { edges, type Edge } from "../db/schema";

/**
 * Cycle check: from the effect, follow edges in the cause → effect direction.
 * If that reaches the cause, inserting cause → effect closes a loop.
 */
export async function closesCycle(db: Db, causeId: string, effectId: string): Promise<boolean> {
  const found = await rows<{ hit: number }>(
    db,
    sql`
      with recursive downstream(id) as (
        select ${effectId}::uuid
        union
        select e.effect_id from edges e join downstream d on e.cause_id = d.id
      )
      select 1 as hit from downstream where id = ${causeId}::uuid limit 1`,
  );
  return found.length > 0;
}

export type EdgeUpsert = {
  causeId: string;
  effectId: string;
  branch?: string | null;
  origin: "ai" | "user";
  pick?: boolean;
  propose?: boolean;
};

/** Creates the edge if needed and bumps its counters. Returns the edge. */
export async function upsertEdge(db: Db, e: EdgeUpsert): Promise<Edge> {
  if (e.causeId === e.effectId) throw new Error("an edge cannot explain a statement by itself");
  const pick = e.pick ? 1 : 0;
  const propose = e.propose ? 1 : 0;

  const [existing] = await db
    .select()
    .from(edges)
    .where(and(eq(edges.causeId, e.causeId), eq(edges.effectId, e.effectId)));
  if (existing) {
    const [updated] = await db
      .update(edges)
      .set({
        pickCount: sql`${edges.pickCount} + ${pick}`,
        proposalCount: sql`${edges.proposalCount} + ${propose}`,
        branch: existing.branch ?? e.branch ?? null,
      })
      .where(eq(edges.id, existing.id))
      .returning();
    return updated;
  }

  const cycle = await closesCycle(db, e.causeId, e.effectId);
  const [inserted] = await db
    .insert(edges)
    .values({
      causeId: e.causeId,
      effectId: e.effectId,
      branch: e.branch ?? null,
      origin: e.origin,
      pickCount: pick,
      proposalCount: propose,
      closesCycle: cycle,
    })
    .onConflictDoUpdate({
      target: [edges.causeId, edges.effectId],
      set: {
        pickCount: sql`${edges.pickCount} + ${pick}`,
        proposalCount: sql`${edges.proposalCount} + ${propose}`,
      },
    })
    .returning();
  return inserted;
}

/** Sets the edge's branch to the label players chose most often for it. */
export async function refreshEdgeBranch(db: Db, edgeId: string): Promise<void> {
  const [top] = await rows<{ branch: string }>(
    db,
    sql`
      select o->>'branch' as branch, count(*) as n
        from turns t, jsonb_array_elements(t.offered) o
       where t.chosen_edge_id = ${edgeId}::uuid
         and (o->>'chosen')::boolean is true
         and o->>'branch' is not null
       group by 1
       order by n desc, branch
       limit 1`,
  );
  if (top) await db.update(edges).set({ branch: top.branch }).where(eq(edges.id, edgeId));
}

/** Explanations of a statement already in the graph, most picked first. */
export async function existingExplanations(db: Db, effectId: string, limit = 5) {
  return rows<{
    edge_id: string;
    cause_id: string;
    text: string;
    branch: string | null;
    pick_count: number;
    proposal_count: number;
    domain: string | null;
    frame: string | null;
  }>(
    db,
    sql`
      select e.id as edge_id, s.id as cause_id, s.text, e.branch, e.pick_count, e.proposal_count,
             s.domain, s.frame
        from edges e
        join statements s on s.id = e.cause_id and s.status = 'active'
       where e.effect_id = ${effectId}::uuid
       order by e.pick_count desc, (e.pick_count - e.flag_count) desc, e.proposal_count desc, e.created_at
       limit ${limit}`,
  );
}
