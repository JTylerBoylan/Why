import { z } from "zod";

export const sameClaimInput = z.object({ a: z.string(), b: z.string() });
export type SameClaimInput = z.infer<typeof sameClaimInput>;

export const sameClaimOutput = z.object({ same: z.boolean(), reason: z.string() });
export type SameClaimOutput = z.infer<typeof sameClaimOutput>;

export function checkSameClaim(out: SameClaimOutput): string | null {
  return out.reason.trim() ? null : "reason must not be empty";
}
