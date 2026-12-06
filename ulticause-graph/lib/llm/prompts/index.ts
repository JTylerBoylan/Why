import { generateExplanations } from "./generate-explanations";
import { sameClaim } from "./same-claim";
import { splitClaims } from "./split-claims";

export const prompts = {
  "generate-explanations": generateExplanations,
  "split-claims": splitClaims,
  "same-claim": sameClaim,
} as const;

export type PromptName = keyof typeof prompts;
