// An ulticause is a sink: a statement with no known deeper explanation, i.e. no
// picked edge pointing into it from a cause.
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client";
import { edges, statements, type UlticauseKind } from "../db/schema";

/** True when some player has picked an explanation of this statement. */
export async function hasPickedExplanation(db: Db, statementId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: edges.id })
    .from(edges)
    .where(and(eq(edges.effectId, statementId), gt(edges.pickCount, 0)))
    .limit(1);
  return Boolean(row);
}

/**
 * Marks a statement as an ulticause, unless players have already picked a
 * deeper explanation for it. A known kind is never downgraded to "unknown".
 * Returns whether the statement is now an ulticause.
 */
export async function markUlticause(db: Db, statementId: string, kind: UlticauseKind): Promise<boolean> {
  if (await hasPickedExplanation(db, statementId)) return false;
  const [current] = await db
    .select({ isUlticause: statements.isUlticause, kind: statements.ulticauseKind })
    .from(statements)
    .where(eq(statements.id, statementId));
  if (!current) return false;
  const nextKind = current.isUlticause && current.kind && kind === "unknown" ? current.kind : kind;
  await db
    .update(statements)
    .set({ isUlticause: true, ulticauseKind: nextKind })
    .where(eq(statements.id, statementId));
  return true;
}

/** Called after a pick: an explained statement is no longer a sink. */
export async function unmarkUlticause(db: Db, statementId: string): Promise<void> {
  await db
    .update(statements)
    .set({ isUlticause: false, ulticauseKind: null })
    .where(and(eq(statements.id, statementId), eq(statements.isUlticause, true)));
}
