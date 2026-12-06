import { sql } from "drizzle-orm";
import { handle } from "@/lib/api";
import { rows } from "@/lib/db/client";
import { config } from "@/lib/config";
import { currentProvider } from "@/lib/llm";

export const runtime = "nodejs";

/** Which providers are active and how big the graph is. */
export async function GET() {
  return handle(async (db) => {
    const [counts] = await rows<{ statements: number; edges: number; ulticauses: number }>(
      db,
      sql`select (select count(*) from statements where status = 'active')::int as statements,
                 (select count(*) from edges)::int as edges,
                 (select count(*) from statements where is_ulticause)::int as ulticauses`,
    );
    return {
      llmProvider: currentProvider().name,
      llmModel: currentProvider().name === "anthropic" ? config.llmModel : null,
      embeddingModel: config.embeddingModel,
      ...counts,
    };
  });
}
