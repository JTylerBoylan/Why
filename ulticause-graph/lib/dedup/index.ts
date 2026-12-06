// The dedup pipeline: split → normalize → search → decide, then (when saving)
// link to the existing statement and store the wording as an alias, or create
// a new statement. Every candidate goes through it before it is shown or saved.
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { statementAliases, statements } from "../db/schema";
import { llm } from "../llm";
import { sameClaimOutput } from "../llm/prompts/same-claim.schema";
import { splitClaimsOutput } from "../llm/prompts/split-claims.schema";
import { logEvent } from "../log";
import { config } from "../config";
import { decide, type Decision } from "./decide";
import { embed } from "./embed";
import { exactKey, inferFrame, normalizeText } from "./normalize";
import { findExact, findNearest } from "./search";

export type ClaimAnalysis = {
  text: string;
  embedding: number[];
  decision: Decision;
};

export type TextAnalysis = {
  claims: ClaimAnalysis[];
  links: { cause: number; effect: number }[];
};

type Ctx = { sessionId?: string | null };

// Words that join two assertions or point outside the text. Text with none of
// them is one self-contained claim, so the split call can be skipped.
const COMPOUND =
  /[;:]|,\s*(so|and|but|which|while|since|as)\b|\b(because|so that|therefore|thus|hence|since|which|while|whereas|although|though|but|and|or|if|then|unless|until|when|whenever|so)\b/i;
const POINTER = /\b(it|its|this|that|these|those|they|them|their|otherwise|he|she|him|her)\b/i;

/** True when text is plainly a single self-contained claim. */
export function looksAtomic(text: string): boolean {
  const t = text.trim().replace(/[.!?]+$/, "");
  if (!t || t.split(/\s+/).length > 25) return false;
  if (/[.!?]\s/.test(t)) return false; // more than one sentence
  return !COMPOUND.test(t) && !POINTER.test(t);
}

/** Splits text into atomic claims and matches each against the graph (read-only). */
export async function analyzeText(db: Db, rawText: string, ctx: Ctx = {}): Promise<TextAnalysis> {
  const split =
    config.skipAtomicSplit && looksAtomic(rawText)
      ? { claims: [rawText.trim()], links: [] }
      : await llm.generate("split-claims", { text: rawText }, splitClaimsOutput, ctx);
  const texts = split.claims.map(normalizeText);
  const vectors = await embed(texts);
  const decisions = await Promise.all(texts.map((t, i) => matchClaim(db, t, vectors[i], ctx)));
  const claims: ClaimAnalysis[] = texts.map((text, i) => ({ text, embedding: vectors[i], decision: decisions[i] }));
  if (claims.length > 1 || claims[0]?.text !== normalizeText(rawText)) {
    logEvent("dedup", { sessionId: ctx.sessionId ?? null, step: "split", raw: rawText, claims: texts, links: split.links });
  }
  return { claims, links: split.links };
}

/** Normalized text → decision. Exact matches skip the embedding search. */
export async function matchClaim(db: Db, text: string, embedding: number[], ctx: Ctx = {}): Promise<Decision> {
  const exact = await findExact(db, text);
  let decision: Decision;
  if (exact) {
    decision = { kind: "same", statementId: exact.statementId, matchedText: exact.text, similarity: 1, via: "exact" };
  } else {
    const neighbors = await findNearest(db, embedding, config.dedup.neighbors);
    decision = await decide(text, neighbors, (a, b) =>
      llm.generate("same-claim", { a, b }, sameClaimOutput, ctx),
    );
  }
  logEvent("dedup", { sessionId: ctx.sessionId ?? null, step: "decide", text, decision });
  return decision;
}

export type ResolveAttrs = {
  domain?: string | null;
  frame?: string | null;
  origin: "ai" | "user" | "seed";
};

/**
 * Turns an analyzed claim into a statement id: links to the matched statement
 * (saving new wording as an alias) or creates a new statement. Re-checks the
 * graph first, since it may have changed since the claim was analyzed.
 */
export async function resolveClaim(
  db: Db,
  claim: { text: string; embedding?: number[]; matchedStatementId?: string | null },
  attrs: ResolveAttrs,
  ctx: Ctx = {},
): Promise<{ statementId: string; created: boolean }> {
  const embedding = claim.embedding ?? (await embed([claim.text]))[0];

  let statementId: string | null = null;
  if (claim.matchedStatementId) statementId = await activeId(db, claim.matchedStatementId);
  if (!statementId) {
    const decision = await matchClaim(db, claim.text, embedding, ctx);
    if (decision.kind === "same") statementId = decision.statementId;
  }

  if (statementId) {
    const [existing] = await db.select({ text: statements.text }).from(statements).where(eq(statements.id, statementId));
    if (existing && exactKey(existing.text) !== exactKey(claim.text)) {
      const [alias] = await db
        .select({ id: statementAliases.id })
        .from(statementAliases)
        .where(and(eq(statementAliases.statementId, statementId), sql`lower(${statementAliases.text}) = lower(${claim.text})`));
      if (!alias) {
        await db.insert(statementAliases).values({ statementId, text: claim.text, embedding });
      }
    }
    return { statementId, created: false };
  }

  const [created] = await db
    .insert(statements)
    .values({
      text: claim.text,
      embedding,
      domain: attrs.domain ?? null,
      frame: attrs.frame ?? inferFrame(claim.text),
      origin: attrs.origin,
    })
    .returning({ id: statements.id });
  return { statementId: created.id, created: true };
}

/** Follows merged_into to the surviving statement. */
export async function activeId(db: Db, id: string): Promise<string | null> {
  let current: string | null = id;
  for (let hops = 0; current && hops < 10; hops++) {
    const [row] = await db
      .select({ status: statements.status, mergedInto: statements.mergedInto })
      .from(statements)
      .where(eq(statements.id, current));
    if (!row) return null;
    if (row.status === "active") return current;
    current = row.mergedInto;
  }
  return null;
}

/**
 * Within one split, the claims nearest the effect (not a cause of another claim
 * in the split) and the claim the next "Why?" should ask about (the last claim
 * that is not itself explained inside the split).
 */
export function splitShape(claimCount: number, links: { cause: number; effect: number }[]) {
  const causes = new Set(links.map((l) => l.cause));
  const effects = new Set(links.map((l) => l.effect));
  const all = [...Array(claimCount).keys()];
  const top = all.filter((i) => !causes.has(i));
  const bottom = all.filter((i) => !effects.has(i));
  return { top: top.length ? top : [claimCount - 1], focus: bottom.length ? bottom[bottom.length - 1] : 0 };
}
