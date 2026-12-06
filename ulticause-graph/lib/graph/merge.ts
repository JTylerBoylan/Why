// Admin merge of a duplicate statement into a survivor. Never deletes rows:
// turns refer to the duplicate, which keeps status=merged and merged_into.
// Every change is written to logs/merge.jsonl so a bad merge can be reversed.
import { and, eq, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { edges, statementAliases, statements } from "../db/schema";
import { embed } from "../dedup/embed";
import { logEvent } from "../log";
import { hasPickedExplanation } from "./ulticause";

export async function mergeStatements(db: Db, duplicateId: string, survivorId: string) {
  if (duplicateId === survivorId) throw new Error("cannot merge a statement into itself");
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [dup] = await t.select().from(statements).where(eq(statements.id, duplicateId));
    const [survivor] = await t.select().from(statements).where(eq(statements.id, survivorId));
    if (!dup || !survivor) throw new Error("both statements must exist");
    if (dup.status !== "active" || survivor.status !== "active") throw new Error("both statements must be active");

    const log: Record<string, unknown>[] = [];

    // Aliases move to the survivor, and the duplicate's wording becomes an alias.
    const moved = await t
      .update(statementAliases)
      .set({ statementId: survivorId })
      .where(eq(statementAliases.statementId, duplicateId))
      .returning({ id: statementAliases.id });
    log.push({ aliasesMoved: moved.map((m) => m.id) });
    const [alias] = await t
      .insert(statementAliases)
      .values({ statementId: survivorId, text: dup.text, embedding: dup.embedding ?? (await embed([dup.text]))[0] })
      .returning({ id: statementAliases.id });
    log.push({ aliasCreated: alias.id });

    // Edges move to the survivor. When the survivor already has the same edge,
    // counts are added to it and the old edge stays attached to the merged row.
    const touching = await t
      .select()
      .from(edges)
      .where(or(eq(edges.causeId, duplicateId), eq(edges.effectId, duplicateId)));
    for (const e of touching) {
      const causeId = e.causeId === duplicateId ? survivorId : e.causeId;
      const effectId = e.effectId === duplicateId ? survivorId : e.effectId;
      if (causeId === effectId) {
        log.push({ edgeLeft: e.id, why: "would explain the survivor by itself" });
        continue;
      }
      const [twin] = await t
        .select()
        .from(edges)
        .where(and(eq(edges.causeId, causeId), eq(edges.effectId, effectId)));
      if (twin) {
        await t
          .update(edges)
          .set({
            pickCount: sql`${edges.pickCount} + ${e.pickCount}`,
            proposalCount: sql`${edges.proposalCount} + ${e.proposalCount}`,
            flagCount: sql`${edges.flagCount} + ${e.flagCount}`,
          })
          .where(eq(edges.id, twin.id));
        log.push({ edgeCountsAdded: { from: e.id, into: twin.id, pick: e.pickCount, proposal: e.proposalCount } });
      } else {
        await t.update(edges).set({ causeId, effectId }).where(eq(edges.id, e.id));
        log.push({ edgeMoved: { id: e.id, from: [e.causeId, e.effectId], to: [causeId, effectId] } });
      }
    }

    await t.update(statements).set({ status: "merged", mergedInto: survivorId }).where(eq(statements.id, duplicateId));

    // Keep the survivor's sink status consistent.
    if ((dup.isUlticause || survivor.isUlticause) && !(await hasPickedExplanation(t, survivorId))) {
      await t
        .update(statements)
        .set({ isUlticause: true, ulticauseKind: survivor.ulticauseKind ?? dup.ulticauseKind ?? "unknown" })
        .where(eq(statements.id, survivorId));
    }

    logEvent("merge", { duplicateId, survivorId, duplicateText: dup.text, survivorText: survivor.text, changes: log });
    return { duplicateId, survivorId, changes: log };
  });
}
