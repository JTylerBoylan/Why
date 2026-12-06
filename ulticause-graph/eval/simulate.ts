// Plays chains automatically to measure how long they get.
// Usage: npm run simulate -- --start "People get tired at night." --strategy first|ai-random [--max 20] [--runs 1]
//   first      always takes the top card (cards are ranked closest-to-root first)
//   ai-random  picks a random fresh AI card, ignoring the graph and the ranking
// Point DATABASE_URL at a scratch database: every run writes to the graph.
import { closeDb, getDb } from "../lib/db/client";
import { endSession, getCandidates, pick, startSession } from "../lib/play";
import { currentProvider } from "../lib/llm";
import { config } from "../lib/config";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const start = arg("start", "People get tired at night.");
const strategy = arg("strategy", "first");
const max = Number(arg("max", "20"));
const runs = Number(arg("runs", "1"));

let seed = 42;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

const db = await getDb();
console.log(`provider: ${currentProvider().name}; db: ${config.databaseUrl}; strategy: ${strategy}; target depth: ${config.chainTargetDepth}`);
const lengths: number[] = [];
for (let r = 0; r < runs; r++) {
  const { session, statement } = await startSession(db, { text: start });
  console.log(`\n0. ${statement?.text}`);
  let depth = 0;
  let ending = "hit max";
  for (; depth < max; ) {
    const c = await getCandidates(db, session.id);
    if (c.noDeeper) {
      ending = `ulticause (${c.ulticauseKind})`;
      break;
    }
    const fresh = c.candidates.filter((x) => x.source === "ai");
    const card = strategy === "ai-random" && fresh.length ? fresh[Math.floor(random() * fresh.length)] : c.candidates[0];
    const p = await pick(db, session.id, card.index);
    depth++;
    const hint = card.rootKind ? ` ⊥root:${card.rootKind}` : card.stepsToRoot !== null ? ` ⊥${card.stepsToRoot}` : "";
    console.log(`${depth}. [${card.branch}${hint}] ${p.nextStatement?.text}`);
    if (p.ended) {
      ending = "loop";
      break;
    }
  }
  if (ending === "hit max") await endSession(db, session.id, "quit");
  console.log(`→ ${depth} whys, ended: ${ending}`);
  lengths.push(depth);
}
console.log(`\nlengths: ${lengths.join(", ")}`);
await closeDb();
