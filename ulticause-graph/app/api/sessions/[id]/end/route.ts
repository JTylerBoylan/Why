import { z } from "zod";
import { handle, jsonBody, uuid } from "@/lib/api";
import { endSession } from "@/lib/play";

export const runtime = "nodejs";

const Body = z.object({ reason: z.enum(["ulticause", "loop", "quit"]) });

/**
 * Ends the session with a reason. "ulticause" means the player says no deeper
 * reason is known; the current statement is then marked as an ulticause.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => {
    const id = uuid.parse((await params).id);
    const { reason } = Body.parse(await jsonBody(req));
    return { summary: await endSession(db, id, reason) };
  });
}
