import { handle, uuid } from "@/lib/api";
import { sessionState } from "@/lib/play";

export const runtime = "nodejs";

/** Session state: the current statement and the chain so far. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => {
    const id = uuid.parse((await params).id);
    const { session, current, summary } = await sessionState(db, id);
    return { sessionId: session.id, ended: Boolean(session.endedAt), endReason: session.endReason, current, summary };
  });
}
