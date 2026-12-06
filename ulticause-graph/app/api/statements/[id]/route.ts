import { handle, notFound, uuid } from "@/lib/api";
import { statementWithLinks } from "@/lib/graph/paths";

export const runtime = "nodejs";

/** A statement with its causes and effects. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (db) => (await statementWithLinks(db, uuid.parse((await params).id))) ?? notFound("statement"));
}
