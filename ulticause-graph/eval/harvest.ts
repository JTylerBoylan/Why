// Turns real dedup decisions from logs/dedup.jsonl into eval pairs to label.
// The hand-written pairs in pairs.json were written alongside the trap guard,
// so they flatter it; pairs from real play keep the eval honest.
//
// Usage: npm run harvest [-- --min 0.75]
//
// Picks the decisions worth a human look: merges the same-claim check made,
// merges on similarity just above the threshold, and rejections of close
// neighbors (including ones below the check threshold that never reached the
// LLM: possible missed merges). Writes them to eval/harvested.json with
// "same": null. Set each to true or false by hand; `npm run eval` then scores
// the labeled ones alongside pairs.json. Rerunning keeps your labels.
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { closeDb, getDb, rows } from "../lib/db/client";
import { config } from "../lib/config";
import { exactKey } from "../lib/dedup/normalize";
import type { Decision } from "../lib/dedup/decide";

type Harvested = {
  a: string;
  b: string;
  same: boolean | null;
  category: string;
  similarity: number;
  predicted: "same" | "new";
  via: string;
  reason?: string;
  traps?: string[];
};

const args = process.argv.slice(2);
const min = Number(args[args.indexOf("--min") + 1]) || 0.75;
const logFile = path.join(config.logDir, "dedup.jsonl");
const outFile = path.join(process.cwd(), "eval", "harvested.json");

if (!fs.existsSync(logFile)) {
  console.log(`No ${logFile} yet: play a few rounds first.`);
  process.exit(0);
}

const key = (a: string, b: string) => [exactKey(a), exactKey(b)].sort().join(" | ");
const handWritten: { a: string; b: string }[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "eval", "pairs.json"), "utf8"));
const existing: Harvested[] = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : [];
const seen = new Set([...handWritten, ...existing].map((p) => key(p.a, p.b)));

// Mock-provider placeholder text is not a real claim.
const isPlaceholder = (t: string) => t.startsWith("Placeholder ");

const pending: (Omit<Harvested, "b"> & { b?: string; neighborId?: string })[] = [];
for (const line of fs.readFileSync(logFile, "utf8").split("\n")) {
  if (!line.trim()) continue;
  let event: { step?: string; text?: string; decision?: Decision };
  try {
    event = JSON.parse(line);
  } catch {
    continue;
  }
  if (event.step !== "decide" || !event.text || !event.decision || isPlaceholder(event.text)) continue;
  const d = event.decision;
  if (d.kind === "same") {
    if (d.via === "exact") continue;
    if (d.via === "threshold" && d.similarity >= 0.97) continue; // near-identical wording
    pending.push({
      a: event.text,
      b: d.matchedText,
      same: null,
      category: "harvested",
      similarity: d.similarity,
      predicted: "same",
      via: d.via,
      reason: d.reason,
      traps: d.traps?.map((t) => t.trap),
    });
  } else {
    for (const r of d.rejected) {
      if (r.similarity < min) continue;
      pending.push({
        a: event.text,
        neighborId: r.statementId,
        same: null,
        category: "harvested",
        similarity: r.similarity,
        predicted: "new",
        via: r.similarity >= config.dedup.checkThreshold ? "rejected" : "below-check",
        reason: r.reason,
        traps: r.traps?.map((t) => t.trap),
      });
    }
  }
}

// Rejections name the neighbor by id; look up its text.
const ids = [...new Set(pending.flatMap((p) => (p.neighborId ? [p.neighborId] : [])))];
const texts = new Map<string, string>();
if (ids.length) {
  const db = await getDb();
  const found = await rows<{ id: string; text: string }>(
    db,
    sql`select id, text from statements where id = any(array[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::uuid[])`,
  );
  for (const f of found) texts.set(f.id, f.text);
  await closeDb();
}

const added: Harvested[] = [];
for (const p of pending) {
  const b = p.b ?? (p.neighborId ? texts.get(p.neighborId) : undefined);
  if (!b || isPlaceholder(b)) continue;
  const k = key(p.a, b);
  if (seen.has(k) || exactKey(p.a) === exactKey(b)) continue;
  seen.add(k);
  const { neighborId: _id, ...rest } = p;
  void _id;
  added.push({ ...rest, b, similarity: Math.round(p.similarity * 1000) / 1000 });
}

added.sort((x, y) => y.similarity - x.similarity);
const all = [...existing, ...added];
fs.writeFileSync(outFile, JSON.stringify(all, null, 2) + "\n");
const unlabeled = all.filter((p) => p.same === null).length;
console.log(`Added ${added.length} pair(s) to eval/harvested.json (${all.length} total, ${unlabeled} still unlabeled).`);
const byVia = new Map<string, number>();
for (const p of added) byVia.set(p.via, (byVia.get(p.via) ?? 0) + 1);
for (const [via, n] of byVia) console.log(`  ${via}: ${n}`);
if (unlabeled) console.log(`Set "same" to true or false on each, then run npm run eval.`);
