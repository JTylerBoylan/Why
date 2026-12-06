// Scores the dedup decision against the labeled same/different pairs and
// reports precision and recall of "same" for each threshold setting.
// Usage: npm run eval [-- --no-guard | --block] [--target 0.95] [--hand-written]
// (--hand-written leaves out the labeled pairs from eval/harvested.json)
//
// Each pair is scored as if `b` were already in the graph and `a` arrived as a
// new candidate: embed both, then run the same decide() used in play. The
// same-claim check uses the configured LLM provider (Claude when credentials
// are set, otherwise the offline mock heuristic); each pair's verdict is
// cached so every threshold setting reuses it.
import fs from "node:fs";
import path from "node:path";
import { decide, type Thresholds } from "../lib/dedup/decide";
import { cosine, embed } from "../lib/dedup/embed";
import { normalizeText } from "../lib/dedup/normalize";
import { config } from "../lib/config";
import { currentProvider, llm } from "../lib/llm";
import { sameClaimOutput } from "../lib/llm/prompts/same-claim.schema";

type Pair = { a: string; b: string; same: boolean; category: string };

const args = process.argv.slice(2);
const noGuard = args.includes("--no-guard");
const guardMode = args.includes("--block") ? ("block" as const) : config.dedup.guardMode;
const target = Number(args[args.indexOf("--target") + 1]) || 0.95;

const pairs: Pair[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "eval", "pairs.json"), "utf8"));
// Pairs harvested from real play (npm run harvest) count once someone labels them.
const harvestedFile = path.join(process.cwd(), "eval", "harvested.json");
if (fs.existsSync(harvestedFile) && !args.includes("--hand-written")) {
  const harvested: (Omit<Pair, "same"> & { same: boolean | null })[] = JSON.parse(fs.readFileSync(harvestedFile, "utf8"));
  for (const h of harvested) if (typeof h.same === "boolean") pairs.push({ a: h.a, b: h.b, same: h.same, category: h.category || "harvested" });
}
const texts = pairs.flatMap((p) => [normalizeText(p.a), normalizeText(p.b)]);
console.log(`${pairs.length} pairs; embeddings: ${config.embeddingModel}; same-claim check: ${currentProvider().name}${noGuard ? "; trap guard OFF" : `; guard mode: ${guardMode}`}`);
const vectors = await embed(texts);
const sims = pairs.map((_, i) => cosine(vectors[2 * i], vectors[2 * i + 1]));

const verdictCache = new Map<number, { same: boolean; reason: string }>();
async function run(t: Thresholds) {
  const results: { pair: Pair; sim: number; predicted: boolean }[] = [];
  for (let i = 0; i < pairs.length; i++) {
    const a = texts[2 * i];
    const b = texts[2 * i + 1];
    const decision = await decide(a, [{ statementId: "b", text: b, similarity: sims[i] }], async (x, y) => {
      if (!verdictCache.has(i)) verdictCache.set(i, await llm.generate("same-claim", { a: x, b: y }, sameClaimOutput));
      return verdictCache.get(i)!;
    }, t, { guard: !noGuard, guardMode });
    results.push({ pair: pairs[i], sim: sims[i], predicted: decision.kind === "same" });
  }
  const tp = results.filter((r) => r.predicted && r.pair.same).length;
  const fp = results.filter((r) => r.predicted && !r.pair.same).length;
  const fn = results.filter((r) => !r.predicted && r.pair.same).length;
  return {
    precision: tp + fp ? tp / (tp + fp) : 1,
    recall: tp + fn ? tp / (tp + fn) : 0,
    tp,
    fp,
    fn,
    falsePositives: results.filter((r) => r.predicted && !r.pair.same),
  };
}

const grid: Thresholds[] = [];
for (const same of [0.9, 0.93, 0.95, 0.97]) {
  for (const check of [0.75, 0.8, 0.85, 0.9]) if (check < same) grid.push({ same, check });
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);
console.log("\n same  check  precision  recall   TP  FP  FN");
let configured: Awaited<ReturnType<typeof run>> | null = null;
for (const t of grid) {
  const r = await run(t);
  const isConfigured = t.same === config.dedup.sameThreshold && t.check === config.dedup.checkThreshold;
  if (isConfigured) configured = r;
  console.log(
    `${t.same.toFixed(2)}  ${t.check.toFixed(2)}   ${pct(r.precision)}   ${pct(r.recall)}  ${String(r.tp).padStart(3)} ${String(r.fp).padStart(3)} ${String(r.fn).padStart(3)}${isConfigured ? "   ← configured" : ""}`,
  );
}

// Per-category view at the configured thresholds.
const t0 = { same: config.dedup.sameThreshold, check: config.dedup.checkThreshold };
const byCat = new Map<string, { n: number; correct: number; sims: number[] }>();
for (let i = 0; i < pairs.length; i++) {
  const d = await decide(texts[2 * i], [{ statementId: "b", text: texts[2 * i + 1], similarity: sims[i] }], async () => verdictCache.get(i) ?? (await llm.generate("same-claim", { a: texts[2 * i], b: texts[2 * i + 1] }, sameClaimOutput)), t0, { guard: !noGuard, guardMode });
  const c = byCat.get(pairs[i].category) ?? { n: 0, correct: 0, sims: [] };
  c.n++;
  c.sims.push(sims[i]);
  if ((d.kind === "same") === pairs[i].same) c.correct++;
  byCat.set(pairs[i].category, c);
}
console.log("\ncategory     pairs  correct  mean cosine");
for (const [cat, c] of byCat) {
  console.log(`${cat.padEnd(12)} ${String(c.n).padStart(5)}  ${pct(c.correct / c.n)}   ${(c.sims.reduce((s, x) => s + x, 0) / c.n).toFixed(3)}`);
}

if (configured) {
  for (const r of configured.falsePositives) {
    console.log(`\nwrong merge (${r.pair.category}, cosine ${r.sim.toFixed(3)}):\n  A: ${r.pair.a}\n  B: ${r.pair.b}`);
  }
  const ok = configured.precision >= target;
  console.log(`\nConfigured thresholds: precision ${pct(configured.precision)} (target ${pct(target)}) → ${ok ? "PASS" : "FAIL"}`);
  process.exitCode = ok ? 0 : 1;
}
