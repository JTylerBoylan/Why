import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { edgeFlags, edges } from "../db/schema";
import { PlayError, ensureUser } from "../play";

/** Records a report that an edge is wrong. One flag per player per edge. */
export async function flagEdge(db: Db, edgeId: string, userId: string | null, reason: string | null) {
  const [edge] = await db.select({ id: edges.id }).from(edges).where(eq(edges.id, edgeId));
  if (!edge) throw new PlayError("edge not found", 404);
  const user = await ensureUser(db, userId);
  const [already] = await db
    .select({ edgeId: edgeFlags.edgeId })
    .from(edgeFlags)
    .where(and(eq(edgeFlags.edgeId, edgeId), eq(edgeFlags.userId, user.id)));
  if (!already) {
    await db.insert(edgeFlags).values({ edgeId, userId: user.id, reason });
    await db.update(edges).set({ flagCount: sql`${edges.flagCount} + 1` }).where(eq(edges.id, edgeId));
  }
  const [updated] = await db.select({ flagCount: edges.flagCount }).from(edges).where(eq(edges.id, edgeId));
  return { edgeId, userId: user.id, flagCount: updated.flagCount, alreadyFlagged: Boolean(already) };
}
