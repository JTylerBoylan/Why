import { z } from "zod";
import { handle, jsonBody, uuid } from "@/lib/api";
import { pick } from "@/lib/play";

export const runtime = "nodejs";

const Body = z.object({ index: z.number().int().min(0) });

/** Saves the chosen candidate as an edge; returns the next statement. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => {
    const id = uuid.parse((await params).id);
    const { index } = Body.parse(await jsonBody(req));
    return pick(db, id, index);
  }, req);
}
