import { z } from "zod";
import { handle } from "@/lib/api";
import { aiStatus } from "@/lib/play";

export const runtime = "nodejs";

const Query = z.object({ userId: z.uuid().optional() });

/** Where fresh explanations come from for this player now, and free turns left today. */
export async function GET(req: Request) {
  return handle(async (db) => aiStatus(db, Query.parse(Object.fromEntries(new URL(req.url).searchParams)).userId), req);
}
