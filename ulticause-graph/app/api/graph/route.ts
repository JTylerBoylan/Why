import { z } from "zod";
import { handle } from "@/lib/api";
import { subgraph } from "@/lib/graph/paths";

export const runtime = "nodejs";

const Query = z.object({
  root: z.uuid(),
  depth: z.coerce.number().int().min(0).max(8).default(2),
  proposals: z.enum(["0", "1"]).default("1"),
});

/** Subgraph around a statement for the graph view. */
export async function GET(req: Request) {
  return handle(async (db) => {
    const q = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
    return subgraph(db, q.root, q.depth, { includeProposals: q.proposals === "1" });
  });
}
