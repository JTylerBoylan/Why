// Step 4 of dedup: decide whether a claim is already in the graph.
// Pure logic (no database) so the evaluation set can run it directly.
import { config } from "../config";
import { trapDifferences, type TrapFinding } from "./traps";

export type Neighbor = { statementId: string; text: string; similarity: number };

export type SameCheck = (a: string, b: string) => Promise<{ same: boolean; reason: string }>;

export type Decision =
  | {
      kind: "same";
      statementId: string;
      matchedText: string;
      similarity: number;
      via: "exact" | "threshold" | "llm";
      reason?: string;
      /** Traps the guard flagged; the same-claim check overruled them. */
      traps?: TrapFinding[];
    }
  | {
      kind: "new";
      /** Why each close neighbor was rejected, for the dedup log. */
      rejected: { statementId: string; similarity: number; reason: string; traps?: TrapFinding[] }[];
    };

export type Thresholds = { same: number; check: number };

export function currentThresholds(): Thresholds {
  return { same: config.dedup.sameThreshold, check: config.dedup.checkThreshold };
}

/** Max same-claim LLM calls per claim; neighbors are tried best-first. */
const MAX_CHECKS = 3;

export async function decide(
  text: string,
  neighbors: Neighbor[],
  sameCheck: SameCheck,
  thresholds: Thresholds = currentThresholds(),
  {
    guard = true,
    guardMode = config.dedup.guardMode,
  }: { guard?: boolean; guardMode?: "route" | "block" } = {},
): Promise<Decision> {
  const rejected: Extract<Decision, { kind: "new" }>["rejected"] = [];
  const seen = new Set<string>();
  let checks = 0;

  const sorted = [...neighbors].sort((x, y) => y.similarity - x.similarity);
  for (const n of sorted) {
    if (n.similarity < thresholds.check) {
      // Log the closest neighbor that never reached the check: a possible
      // missed merge for `npm run harvest` to surface.
      if (!rejected.length && !seen.size) {
        rejected.push({ statementId: n.statementId, similarity: n.similarity, reason: "below the check threshold" });
      }
      break;
    }
    // Several aliases can point at one statement; the best one decides.
    if (seen.has(n.statementId)) continue;
    seen.add(n.statementId);

    // A flagged trap (quantifier, negation, direction, frame) means the pair
    // is never merged on similarity alone. In "route" mode the same-claim
    // check decides; in "block" mode the pair is treated as different.
    const traps = guard ? trapDifferences(text, n.text) : [];
    if (traps.length && guardMode === "block") {
      rejected.push({ statementId: n.statementId, similarity: n.similarity, reason: traps[0].reason, traps });
      continue;
    }
    if (!traps.length && n.similarity >= thresholds.same) {
      return { kind: "same", statementId: n.statementId, matchedText: n.text, similarity: n.similarity, via: "threshold" };
    }
    if (checks >= MAX_CHECKS) break;
    checks++;
    const verdict = await sameCheck(text, n.text);
    if (verdict.same) {
      return {
        kind: "same",
        statementId: n.statementId,
        matchedText: n.text,
        similarity: n.similarity,
        via: "llm",
        reason: verdict.reason,
        ...(traps.length ? { traps } : {}),
      };
    }
    rejected.push({
      statementId: n.statementId,
      similarity: n.similarity,
      reason: verdict.reason,
      ...(traps.length ? { traps } : {}),
    });
  }
  return { kind: "new", rejected };
}
