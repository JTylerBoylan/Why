import { z } from "zod";

export const claimStatus = z.enum(["established", "leading_hypothesis", "contested"]);
export const ulticauseKindSchema = z.enum([
  "physical_axiom",
  "logical_truth",
  "theological",
  "unknown",
]);

export const generateExplanationsInput = z.object({
  /** The statement the player asked "Why?" about. */
  statement: z.string(),
  /** Up to the last 5 statements of the chain, oldest first (excluding `statement`). */
  chain: z.array(z.string()).max(5),
  /** Up to 5 explanations of `statement` already in the graph. */
  existing: z
    .array(z.object({ text: z.string(), branch: z.string().nullable(), pick_count: z.number() }))
    .max(5),
  /** Set when the graph already marks `statement` as an ulticause. */
  graph_ulticause_kind: ulticauseKindSchema.nullable(),
  /** Number of "why" steps taken so far in this chain. */
  depth: z.number().int().min(0),
  /** Chains should usually reach a root in about this many whys. */
  target_depth: z.number().int().min(1),
  /** Roots (ulticauses) already in the graph, so chains can converge on them. */
  known_roots: z.array(z.object({ text: z.string(), kind: ulticauseKindSchema })).max(20),
  /** Graph statements similar to `statement` that already lead to a root. */
  nearby_rooted: z.array(z.object({ text: z.string(), steps_to_root: z.number().int().min(0) })).max(8),
});
export type GenerateExplanationsInput = z.infer<typeof generateExplanationsInput>;

export const generateExplanationsOutput = z.object({
  candidates: z
    .array(
      z.object({
        text: z.string(),
        branch: z.string(),
        domain: z.string(),
        frame: z.string().nullable(),
        status: claimStatus,
        /** Set when this candidate is itself a root: no deeper explanation exists. */
        root_kind: ulticauseKindSchema.nullable(),
      }),
    )
    .max(5),
  no_deeper_explanation: z.boolean(),
  ulticause_kind: ulticauseKindSchema.nullable(),
});
export type GenerateExplanationsOutput = z.infer<typeof generateExplanationsOutput>;

/** Rules a JSON schema cannot express. Returns a problem description or null. */
export function checkGenerateExplanations(out: GenerateExplanationsOutput): string | null {
  if (out.no_deeper_explanation) {
    if (!out.ulticause_kind) return "ulticause_kind is required when no_deeper_explanation is true";
    return null;
  }
  if (out.ulticause_kind !== null) return "ulticause_kind must be null unless no_deeper_explanation";
  if (out.candidates.length < 1) return "return 1 to 5 candidates, or set no_deeper_explanation";
  for (const c of out.candidates) {
    const words = c.text.trim().split(/\s+/).length;
    if (words > 20) return `candidate has ${words} words; the limit is 20: "${c.text}"`;
    if (!c.text.trim()) return "candidate text is empty";
  }
  return null;
}
