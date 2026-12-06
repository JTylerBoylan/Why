import { z } from "zod";

export const splitClaimsInput = z.object({ text: z.string() });
export type SplitClaimsInput = z.infer<typeof splitClaimsInput>;

export const splitClaimsOutput = z.object({
  claims: z.array(z.string()),
  /** Indexes into claims: claims[cause] explains claims[effect]. */
  links: z.array(z.object({ cause: z.number().int(), effect: z.number().int() })),
});
export type SplitClaimsOutput = z.infer<typeof splitClaimsOutput>;

export function checkSplitClaims(out: SplitClaimsOutput): string | null {
  if (out.claims.length < 1) return "claims must hold at least one claim";
  if (out.claims.some((c) => !c.trim())) return "claims must not be empty";
  for (const l of out.links) {
    if (l.cause === l.effect) return "a link cannot point a claim at itself";
    for (const i of [l.cause, l.effect]) {
      if (i < 0 || i >= out.claims.length) return `link index ${i} is out of range`;
    }
  }
  return null;
}
