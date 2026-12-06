import { z } from "zod";
import { handle, jsonBody } from "@/lib/api";
import { startSession } from "@/lib/play";

export const runtime = "nodejs";

const Body = z
  .object({
    statementId: z.uuid().optional(),
    text: z.string().trim().min(3).max(300).optional(),
    random: z.boolean().optional(),
    userId: z.uuid().nullish(),
    handle: z.string().max(40).nullish(),
  })
  .refine((b) => b.statementId || b.text || b.random, {
    message: "give a statementId, text, or random: true",
  });

/** Starts a session from a statement id, typed text, or a random statement. */
export async function POST(req: Request) {
  return handle(async (db) => {
    const body = Body.parse(await jsonBody(req));
    const { session, user, statement } = await startSession(db, body);
    return { sessionId: session.id, userId: user.id, handle: user.handle, statement };
  }, req);
}
