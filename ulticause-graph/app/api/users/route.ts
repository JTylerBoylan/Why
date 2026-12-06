import { z } from "zod";
import { handle, jsonBody } from "@/lib/api";
import { ensureUser } from "@/lib/play";

export const runtime = "nodejs";

const Body = z.object({ userId: z.uuid().nullish(), handle: z.string().trim().max(40).nullish() });

/** Returns the given anonymous player, or creates one. */
export async function POST(req: Request) {
  return handle(async (db) => {
    const body = Body.parse(await jsonBody(req));
    const user = await ensureUser(db, body.userId, body.handle);
    return { userId: user.id, handle: user.handle };
  });
}
