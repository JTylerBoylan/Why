import { handle, notFound, uuid } from "@/lib/api";
import { fingerprint } from "@/lib/fingerprint";

export const runtime = "nodejs";

/** A player's explanatory fingerprint. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => (await fingerprint(db, uuid.parse((await params).id))) ?? notFound("player"));
}
