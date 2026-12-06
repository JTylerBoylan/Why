import { z } from "zod";
import { handle, jsonBody, uuid } from "@/lib/api";
import { flagEdge } from "@/lib/graph/flags";

export const runtime = "nodejs";

const Body = z.object({ userId: z.uuid().nullish(), reason: z.string().trim().max(500).nullish() });

/** Reports an edge as wrong. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => {
    const edgeId = uuid.parse((await params).id);
    const body = Body.parse(await jsonBody(req));
    return flagEdge(db, edgeId, body.userId ?? null, body.reason ?? null);
  });
}
