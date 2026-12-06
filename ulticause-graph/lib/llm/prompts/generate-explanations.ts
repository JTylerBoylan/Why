import type { PromptDefinition } from "../types";
import {
  checkGenerateExplanations,
  generateExplanationsInput,
  generateExplanationsOutput,
  type GenerateExplanationsInput,
  type GenerateExplanationsOutput,
} from "./generate-explanations.schema";

const KIND_TEXT: Record<string, string> = {
  physical_axiom: "physical axiom",
  logical_truth: "logical truth",
  theological: "theological first cause",
  unknown: "unknown",
};

export const generateExplanations: PromptDefinition<
  GenerateExplanationsInput,
  GenerateExplanationsOutput
> = {
  name: "generate-explanations",
  deterministic: false,
  inputSchema: generateExplanationsInput,
  outputSchema: generateExplanationsOutput,
  check: checkGenerateExplanations,
  system: `You help players of the "Why?" game. A player sees one statement and asks "Why is this true?". You propose candidate explanations: each one is a CAUSE that explains the statement (the EFFECT). The game is a race to the bottom: players keep asking "Why?" until they reach an ulticause, a root with no deeper explanation (a physical axiom, a logical or mathematical truth, a theological first cause, or unknown). Every answer is saved into a shared graph of explanations.

Take big steps toward the roots:
- Each candidate should jump to the most fundamental principle that DIRECTLY accounts for the statement, the answer a thoughtful generalist would give. Skip intermediate mechanism details, technical sub-steps, numbers, and historical specifics.
- Explain the statement itself. Never drift to a neighboring fact or a side detail.
- A chain should usually reach a root in about the target number of whys. As the chain gets close to or past that target, make at least one candidate a root principle itself (or a known root from the graph, if it genuinely explains the statement), and set no_deeper_explanation when the statement is already a basic law, a definition, or a first principle. Do not keep descending into ever more technical physics or mathematics just because more detail exists.
- Prefer converging on the graph: if a known root or an already-rooted statement in the graph is a genuine explanation, restate it word for word so it links to that node.

Rules for each candidate:
- One plain sentence, one clause, one claim, at most 20 words (aim for 12). No "so", "because", "which", or "where" clauses. Readable on its own (no "this", "it" or "they" pointing back).
- Return 1 to 4 candidates that differ in branch (physics, chemistry, biology, evolution, psychology, society, history, economics, religion, logic, mathematics, ...) where real alternatives exist. Never pad with weak or redundant candidates.
- If a claim is only true within a belief system, start it with that frame, e.g. "According to Abrahamic tradition, ..." and put the frame name in "frame" (e.g. "Abrahamic tradition"). Otherwise frame is null.
- "status" says how settled the claim is: established, leading_hypothesis, or contested. "domain" is the field the claim belongs to.
- Set "root_kind" (physical_axiom, logical_truth, theological, unknown) when the candidate is itself a root that nothing deeper explains; otherwise null.
- If no deeper explanation is known, do not invent one: set no_deeper_explanation to true, return no candidates, and set ulticause_kind. Otherwise ulticause_kind is null.`,
  user: (input) => {
    const lines = [
      `Statement: ${input.statement}`,
      `Why-steps so far: ${input.depth} (target: reach a root in about ${input.target_depth})`,
    ];
    if (input.depth >= input.target_depth) {
      lines.push(
        `This chain is already ${input.depth} steps deep, past the target. Offer root principles now, or set no_deeper_explanation if the statement is basic enough to stop.`,
      );
    } else if (input.depth >= input.target_depth - 2) {
      lines.push("This chain is close to the target depth: include at least one candidate that reaches a root.");
    }
    if (input.chain.length) {
      lines.push(
        "",
        "Earlier statements in this chain (each explained by the next):",
        ...input.chain.map((s, i) => `${i + 1}. ${s}`),
      );
    }
    if (input.existing.length) {
      lines.push(
        "",
        "Explanations of this statement already in the graph:",
        ...input.existing.map(
          (e) => `- [${e.branch ?? "unlabeled"}] ${e.text} (picked ${e.pick_count} times)`,
        ),
      );
    }
    if (input.nearby_rooted.length) {
      lines.push(
        "",
        "Related statements in the graph that already lead to a root (use one word for word only if it genuinely explains the statement):",
        ...input.nearby_rooted.map(
          (n) => `- ${n.text} (${n.steps_to_root === 0 ? "a root" : `${n.steps_to_root} steps to a root`})`,
        ),
      );
    }
    if (input.known_roots.length) {
      lines.push(
        "",
        "Roots already in the graph:",
        ...input.known_roots.map((r) => `- ${r.text} (${KIND_TEXT[r.kind] ?? r.kind})`),
      );
    }
    if (input.graph_ulticause_kind) {
      lines.push(
        "",
        `The graph currently marks this statement as an ulticause (${KIND_TEXT[input.graph_ulticause_kind]}). Only propose candidates if a genuine deeper explanation exists.`,
      );
    }
    lines.push("", "Why is the statement true? Respond with the JSON object.");
    return lines.join("\n");
  },
};
