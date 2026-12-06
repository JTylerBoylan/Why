import type { PromptDefinition } from "../types";
import {
  checkSplitClaims,
  splitClaimsInput,
  splitClaimsOutput,
  type SplitClaimsInput,
  type SplitClaimsOutput,
} from "./split-claims.schema";

export const splitClaims: PromptDefinition<SplitClaimsInput, SplitClaimsOutput> = {
  name: "split-claims",
  deterministic: true,
  inputSchema: splitClaimsInput,
  outputSchema: splitClaimsOutput,
  check: checkSplitClaims,
  system: `You split text into atomic claims for a graph of explanations. An atomic claim holds exactly one assertion.

Rules:
- If the text already holds one self-contained claim, return it unchanged as the only claim, with no links.
- Split compound text ("X, so Y", "X because Y", "X and Y" joining two separate assertions) into separate claims.
- Keep the original wording as far as possible. Only add the words needed for each claim to stand on its own: replace "it", "this", "that", "they" and "otherwise" with what they refer to, even when the text holds a single claim. Do not paraphrase, soften, strengthen, or add new information.
- Keep quantifiers ("all", "most", "always", "usually"), negations, and belief frames ("According to Abrahamic tradition, ...") exactly; a frame that covers the whole text applies to every claim split from it.
- A noun phrase joined by "and" ("attention and conflict") is not two claims.
- A parenthetical name for the same idea ("(Pauli exclusion)") stays inside its claim.
- links lists explanation relationships stated in the text: {"cause": i, "effect": j} means claims[i] explains claims[j]. "X, so Y" gives X → Y; "Y because X" gives X → Y. Claims merely listed side by side have no link.
- List claims in the order they appear in the text.`,
  user: (input) => `Text: ${input.text}\n\nRespond with the JSON object.`,
};
