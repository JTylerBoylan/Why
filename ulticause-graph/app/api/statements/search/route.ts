import { z } from "zod";
import { handle } from "@/lib/api";
import { searchStatements } from "@/lib/search";

export const runtime = "nodejs";

/** Text and similarity search. */
export async function GET(req: Request) {
  return handle(async (db) => {
    const url = new URL(req.url);
    const q = z.string().trim().min(1).max(300).parse(url.searchParams.get("q") ?? "");
    return { query: q, results: await searchStatements(db, q) };
  });
}
