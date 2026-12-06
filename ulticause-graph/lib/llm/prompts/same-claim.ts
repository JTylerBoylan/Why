import type { PromptDefinition } from "../types";
import {
  checkSameClaim,
  sameClaimInput,
  sameClaimOutput,
  type SameClaimInput,
  type SameClaimOutput,
} from "./same-claim.schema";

export const sameClaim: PromptDefinition<SameClaimInput, SameClaimOutput> = {
  name: "same-claim",
  deterministic: true,
  inputSchema: sameClaimInput,
  outputSchema: sameClaimOutput,
  check: checkSameClaim,
  system: `You decide whether two statements make the same claim, so a graph of explanations keeps one node per claim.

Answer "same": true only if both statements would be true or false in exactly the same situations. Different wording, word order, synonyms and grammatical voice are fine when the truth conditions are identical.

Answer "same": false whenever the claims could come apart. Watch especially for these traps, which look nearly identical but are different claims:
- Quantifiers and frequency: "all" vs "most" vs "some", "always" vs "usually" vs "often".
- Negation: "X causes Y" vs "X does not cause Y".
- Direction: "A explains B" vs "B explains A"; "A causes B" vs "B causes A"; "more than" vs "less than".
- Frame: "God created life" vs "According to Abrahamic tradition, God created life" (a framed claim reports a belief; an unframed one asserts it).
- Added or dropped conditions, scope, or degree ("in water", "strongly", "on Earth").
- A claim versus a narrower or broader claim that implies it.

In "reason", name the difference in one short sentence (for example "A says all, B says most."), or say why they match.`,
  user: (input) => `Statement A: ${input.a}\nStatement B: ${input.b}\n\nRespond with the JSON object.`,
};
