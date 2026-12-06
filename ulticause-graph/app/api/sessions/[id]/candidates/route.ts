import { handle, uuid } from "@/lib/api";
import { getCandidates } from "@/lib/play";

export const runtime = "nodejs";

/** Generates and deduplicates explanations for the current statement. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => getCandidates(db, uuid.parse((await params).id)), req);
}
