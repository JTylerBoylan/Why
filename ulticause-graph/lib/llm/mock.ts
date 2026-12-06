// Deterministic stand-in for a real model. Used when no LLM credentials are set
// and in tests, so the whole app runs offline. It is not meant to be smart:
// generated explanations are clearly labelled placeholders.
import { createHash } from "node:crypto";
import { seedChains } from "../../seed/chains";
import { sameClaimHeuristic } from "../dedup/traps";
import { normalizeText } from "../dedup/normalize";
import { config } from "../config";
import type { LlmProvider, PromptDefinition } from "./types";
import type { GenerateExplanationsInput } from "./prompts/generate-explanations.schema";
import type { SplitClaimsInput } from "./prompts/split-claims.schema";
import type { SameClaimInput } from "./prompts/same-claim.schema";

const BRANCHES: { branch: string; domain: string }[] = [
  { branch: "physics", domain: "physics" },
  { branch: "evolution", domain: "biology" },
  { branch: "society", domain: "society" },
  { branch: "psychology", domain: "psychology" },
  { branch: "chemistry", domain: "chemistry" },
];

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

const splitFixtures = new Map<string, { claims: string[]; links: { cause: number; effect: number }[] }>();
for (const chain of seedChains) {
  for (const item of chain.items) {
    if (item.expectedSplit) splitFixtures.set(normalizeText(item.raw).toLowerCase(), item.expectedSplit);
  }
}

function sentence(s: string): string {
  const t = s.trim().replace(/[.!?]+$/, "");
  return t.charAt(0).toUpperCase() + t.slice(1) + ".";
}

function mockGenerate(input: GenerateExplanationsInput) {
  if (input.graph_ulticause_kind) {
    return { candidates: [], no_deeper_explanation: true, ulticause_kind: input.graph_ulticause_kind };
  }
  if (input.depth >= config.mockMaxDepth) {
    return { candidates: [], no_deeper_explanation: true, ulticause_kind: "unknown" };
  }
  const h = hash(input.statement);
  const start = parseInt(h.slice(0, 2), 16) % BRANCHES.length;
  const candidates = [0, 1, 2].map((i) => {
    const { branch, domain } = BRANCHES[(start + i) % BRANCHES.length];
    const code = h.slice(2 + i * 4, 6 + i * 4).toUpperCase();
    return {
      text: `Placeholder ${branch} cause ${code} explains the previous claim.`,
      branch,
      domain,
      frame: null,
      status: "contested" as const,
      root_kind: null,
    };
  });
  return { candidates, no_deeper_explanation: false, ulticause_kind: null };
}

function mockSplit(input: SplitClaimsInput) {
  const normalized = normalizeText(input.text);
  const fixture = splitFixtures.get(normalized.toLowerCase());
  if (fixture) return fixture;
  const so = normalized.match(/^(.+?),\s+so\s+(.+)$/i);
  if (so) return { claims: [sentence(so[1]), sentence(so[2])], links: [{ cause: 0, effect: 1 }] };
  const because = normalized.match(/^(.+?)\s+because\s+(.+)$/i);
  if (because) {
    return { claims: [sentence(because[1]), sentence(because[2])], links: [{ cause: 1, effect: 0 }] };
  }
  return { claims: [normalized], links: [] };
}

function mockSame(input: SameClaimInput) {
  return sameClaimHeuristic(input.a, input.b);
}

export const mockProvider: LlmProvider = {
  name: "mock",
  async complete<I, O>(prompt: PromptDefinition<I, O>, input: I): Promise<unknown> {
    switch (prompt.name) {
      case "generate-explanations":
        return mockGenerate(input as GenerateExplanationsInput);
      case "split-claims":
        return mockSplit(input as SplitClaimsInput);
      case "same-claim":
        return mockSame(input as SameClaimInput);
      default:
        throw new Error(`mock provider has no handler for prompt "${prompt.name}"`);
    }
  },
};
