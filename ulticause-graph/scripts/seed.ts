// Loads the seed chains from the original game as the first graph. Every item
// goes through the same split → normalize → search → decide pipeline as play.
// Usage: npm run seed [-- --force]
import { eq } from "drizzle-orm";
import { closeDb, getDb, type Db } from "../lib/db/client";
import { statements } from "../lib/db/schema";
import { analyzeText, resolveClaim, splitShape } from "../lib/dedup";
import { upsertEdge } from "../lib/graph/edges";
import { markUlticause } from "../lib/graph/ulticause";
import { currentProvider } from "../lib/llm";
import { seedChains } from "../seed/chains";
import { config } from "../lib/config";

export async function seed(db: Db, { quiet = false } = {}) {
  const say = quiet ? () => {} : console.log;
  const differences: string[] = [];

  for (const chain of seedChains) {
    say(`\n${chain.name}`);
    let previousFocus: string | null = null;

    for (const item of chain.items) {
      let analysis = await analyzeText(db, item.raw);
      const claims = analysis.claims.map((c) => c.text);
      if (item.expectedSplit && JSON.stringify(item.expectedSplit.claims) !== JSON.stringify(claims)) {
        differences.push(`"${item.raw}"\n    expected ${JSON.stringify(item.expectedSplit.claims)}\n    got      ${JSON.stringify(claims)}`);
        // The split step sees one item without its chain, so it cannot resolve
        // "that"/"otherwise"; the hand-written split resolves them. Match it instead.
        const expected = await Promise.all(item.expectedSplit.claims.map((c) => analyzeText(db, c)));
        analysis = { claims: expected.map((a) => a.claims[0]), links: item.expectedSplit.links };
      }
      const ids: string[] = [];
      for (const c of analysis.claims) {
        const { statementId, created } = await resolveClaim(
          db,
          { text: c.text, embedding: c.embedding, matchedStatementId: c.decision.kind === "same" ? c.decision.statementId : null },
          { origin: "seed", domain: item.domain, frame: item.frame ?? null },
        );
        ids.push(statementId);
        say(`  ${created ? "+" : "="} ${c.text}`);
      }
      // A frame named on the item applies to every claim split from it.
      if (item.frame) {
        for (const id of ids) {
          const [s] = await db.select({ frame: statements.frame }).from(statements).where(eq(statements.id, id));
          if (!s?.frame) await db.update(statements).set({ frame: item.frame }).where(eq(statements.id, id));
        }
      }
      for (const l of analysis.links) {
        if (ids[l.cause] !== ids[l.effect]) {
          await upsertEdge(db, { causeId: ids[l.cause], effectId: ids[l.effect], branch: item.branch, origin: "user", pick: true, propose: true });
        }
      }
      const shape = splitShape(ids.length, analysis.links);
      if (previousFocus) {
        for (const t of shape.top) {
          if (ids[t] !== previousFocus) {
            await upsertEdge(db, { causeId: ids[t], effectId: previousFocus, branch: item.branch, origin: "user", pick: true, propose: true });
          }
        }
      }
      previousFocus = ids[shape.focus];
    }

    if (chain.ulticauseKind && previousFocus) {
      await markUlticause(db, previousFocus, chain.ulticauseKind);
      say(`  ⊥ ulticause (${chain.ulticauseKind})`);
    }
  }
  return { differences };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!);
if (isMain) {
  const db = await getDb();
  const [any] = await db.select({ id: statements.id }).from(statements).where(eq(statements.origin, "seed")).limit(1);
  if (any && !process.argv.includes("--force")) {
    console.log("Seed data is already loaded (pass --force to load it again).");
  } else {
    console.log(`Seeding ${config.databaseUrl} (LLM: ${currentProvider().name}, embeddings: ${config.embeddingModel})`);
    const { differences } = await seed(db);
    if (differences.length) {
      console.log(`\nThe split step differed from the expected split for ${differences.length} item(s); the expected split was used:`);
      for (const d of differences) console.log(`  ${d}`);
    }
    const count = await db.$count(statements);
    console.log(`\nDone: ${count} statements.`);
  }
  await closeDb();
}
