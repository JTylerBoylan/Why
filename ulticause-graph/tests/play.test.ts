// Integration tests on an in-memory PGlite database with the mock LLM.
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb, rows, type Db } from "../lib/db/client";
import { edges, statements, turns } from "../lib/db/schema";
import { closesCycle, upsertEdge } from "../lib/graph/edges";
import { mergeStatements } from "../lib/graph/merge";
import { statementWithLinks } from "../lib/graph/paths";
import { endSession, getCandidates, pick, sessionSummary, startSession } from "../lib/play";
import { clearLlmMemo, setLlmProvider } from "../lib/llm";
import { mockProvider } from "../lib/llm/mock";
import { looksAtomic, resolveClaim } from "../lib/dedup";
import { runWithLlmContext } from "../lib/llm/context";
import { llmUsage } from "../lib/db/schema";
import { ipSubject } from "../lib/usage";
import { handle } from "../lib/api";
import { fingerprint } from "../lib/fingerprint";
import { seedChains } from "../seed/chains";
import { seed } from "../scripts/seed";

let db: Db;

async function idOf(text: string): Promise<string> {
  const [s] = await db.select({ id: statements.id }).from(statements).where(eq(statements.text, text));
  if (!s) throw new Error(`no statement "${text}"`);
  return s.id;
}

/** Plays from `startText`, always picking the card with the expected next text. */
async function playPath(startText: string, path: string[], userId?: string) {
  const { session, user } = await startSession(db, { statementId: await idOf(startText), userId });
  for (const next of path) {
    const c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error(`chain ended early before "${next}"`);
    const card = c.candidates.find((x) => x.text === next);
    if (!card) throw new Error(`no card "${next}" among ${c.candidates.map((x) => x.text).join(" | ")}`);
    const p = await pick(db, session.id, card.index);
    expect(p.nextStatement?.text).toBe(next);
  }
  return { sessionId: session.id, userId: user.id };
}

beforeAll(async () => {
  db = await getDb();
  await seed(db, { quiet: true });
});

describe("milestone 1: seeded graph", () => {
  it("returns a seeded statement with its causes and effects", async () => {
    const view = await statementWithLinks(db, await idOf("Nothing travels faster than light."));
    expect(view?.causes.map((c) => c.text)).toEqual([
      "If anything traveled faster than light, some observers would see effects before causes.",
    ]);
    expect(view?.effects.map((c) => c.text)).toEqual(["Changes in a charge's field spread at light speed."]);
  });

  it("keeps one node for the shared start and marks the four roots", async () => {
    const [{ n }] = await rows<{ n: number }>(db, sql`select count(*)::int as n from statements where text = 'People wear clothes.'`);
    expect(n).toBe(1);
    const roots = await db.select({ text: statements.text, kind: statements.ulticauseKind }).from(statements).where(eq(statements.isUlticause, true));
    expect(roots.map((r) => r.kind).sort()).toEqual(["logical_truth", "physical_axiom", "physical_axiom", "theological"]);
  });

  it("splits compound seed items and links them cause → effect", async () => {
    const lessDense = await idOf("Hotter rock is less dense than cooler rock.");
    const rises = await idOf("Less dense rock rises.");
    const [e] = await db.select().from(edges).where(eq(edges.causeId, lessDense));
    expect(e.effectId).toBe(rises);
  });

  it("gives every framed claim in chain 4 the Abrahamic frame", async () => {
    const framed = await db.select({ text: statements.text, frame: statements.frame }).from(statements).where(sql`${statements.text} like 'According to Abrahamic%'`);
    expect(framed.length).toBeGreaterThanOrEqual(8);
    expect(framed.every((f) => f.frame === "Abrahamic tradition")).toBe(true);
  });
});

describe("milestone 2 + 5: play loop, ulticauses and summary", () => {
  it("plays seed chain 3 to its ulticause and produces the right summary", async () => {
    const chain = seedChains[2];
    const expected = [
      "Societies have rules about covering the body.",
      "Covering the body limits sexual attention and conflict.",
      "People compete for and guard partners.",
      "Ancestors who competed for and guarded partners had more children.",
      "Traits that lead to more children spread.",
      "Whatever leaves more copies becomes a bigger share.",
      'Leaving more copies means becoming a bigger share, by what "more" means.',
    ];
    const { sessionId } = await playPath("People wear clothes.", expected);
    const end = await getCandidates(db, sessionId);
    expect(end.noDeeper).toBe(true);
    if (!end.noDeeper) return;
    expect(end.ulticauseKind).toBe(chain.ulticauseKind);
    const s = end.summary;
    expect(s.endReason).toBe("ulticause");
    expect(s.start.text).toBe("People wear clothes.");
    expect(s.path.map((p) => p.text)).toEqual(["People wear clothes.", ...expected]);
    expect(s.ulticause?.text).toBe(expected[expected.length - 1]);
    expect(s.ulticause?.ulticauseKind).toBe("logical_truth");
    expect(s.depth).toBe(7);
    // The first fork offered the other seeded routes (evolution, religion, status) and fresh AI branches.
    const firstFork = s.branchesNotTaken.filter((b) => b.step === 1).map((b) => b.text);
    expect(firstFork).toContain("Humans lost most of their body hair.");
    expect(firstFork).toContain("According to Abrahamic tradition, God wants bodies covered.");
    expect(firstFork).toContain("Clothes signal identity.");
    // Every step is saved in turns.
    const saved = await db.select().from(turns).where(eq(turns.sessionId, sessionId));
    expect(saved.filter((t) => t.chosenEdgeId)).toHaveLength(7);
  });

  it("plays seed chain 4 to the theological root", async () => {
    const path = [
      "According to Abrahamic tradition, God wants bodies covered.",
      "According to Abrahamic tradition, Adam and Eve were ashamed after eating the forbidden fruit.",
      "According to Abrahamic tradition, Adam and Eve's disobedience cost them their innocence.",
      "According to Abrahamic tradition, God gave humans free will.",
      "According to Abrahamic tradition, love only counts if freely chosen.",
      "According to Abrahamic tradition, love is God's nature.",
      "According to Abrahamic tradition, God is the uncaused first cause.",
    ];
    // Step 2 shows the compound seed explanation as its top claim ("God clothed Adam and Eve");
    // the seed linked the shame claim beneath it, so walk via the top claim.
    const { session } = await startSession(db, { statementId: await idOf("People wear clothes.") });
    let c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    await pick(db, session.id, c.candidates.find((x) => x.text === path[0])!.index);
    c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    const clothed = c.candidates.find((x) => x.text === "According to Abrahamic tradition, God clothed Adam and Eve.")!;
    await pick(db, session.id, clothed.index);
    c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    await pick(db, session.id, c.candidates.find((x) => x.text === path[1])!.index);
    for (const next of path.slice(2)) {
      c = await getCandidates(db, session.id);
      if (c.noDeeper) throw new Error("unexpected end");
      await pick(db, session.id, c.candidates.find((x) => x.text === next)!.index);
    }
    const end = await getCandidates(db, session.id);
    expect(end.noDeeper && end.ulticauseKind).toBe("theological");
  });

  it("shows pick counts and marks candidates already in the graph", async () => {
    const { session } = await startSession(db, { statementId: await idOf("The sky is blue.") });
    const c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    const seeded = c.candidates.filter((x) => x.source === "graph");
    expect(seeded.length).toBe(2);
    expect(seeded.every((x) => x.inGraph && x.pickCount >= 1)).toBe(true);
    // Asking again before picking returns the same cards.
    const again = await getCandidates(db, session.id);
    expect(!again.noDeeper && again.turnId).toBe(c.turnId);
  });

  it("keeps unpicked new AI text out of the graph by default (PROPOSALS=gate)", async () => {
    const { session } = await startSession(db, { statementId: await idOf("Clothes signal identity.") });
    const c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    const unpicked = c.candidates.find((x) => x.source === "ai" && !x.inGraph)!;
    await pick(db, session.id, c.candidates.find((x) => x.source === "graph")!.index);
    const found = await db.select().from(statements).where(eq(statements.text, unpicked.text));
    expect(found).toEqual([]);
    // The card is still recorded with the turn.
    const [t] = await db.select().from(turns).where(eq(turns.sessionId, session.id));
    expect(t.offered.some((o) => o.text === unpicked.text && !o.chosen)).toBe(true);
  });

  it("keeps unpicked proposals as low-weight edges with PROPOSALS=keep", async () => {
    process.env.PROPOSALS = "keep";
    process.env.CANDIDATE_CACHE_HOURS = "0";
    try {
      const { session } = await startSession(db, { statementId: await idOf("Clothes signal identity.") });
      const c = await getCandidates(db, session.id);
      if (c.noDeeper) throw new Error("unexpected end");
      const unpicked = c.candidates.find((x) => x.source === "ai")!;
      await pick(db, session.id, c.candidates.find((x) => x.source === "graph")!.index);
      const [e] = await rows<{ pick_count: number; proposal_count: number }>(
        db,
        sql`select e.pick_count, e.proposal_count from edges e join statements s on s.id = e.cause_id where s.text = ${unpicked.text}`,
      );
      expect(e).toEqual({ pick_count: 0, proposal_count: 1 });
    } finally {
      delete process.env.PROPOSALS;
      delete process.env.CANDIDATE_CACHE_HOURS;
    }
  });

  it("player 'no deeper reason' marks the current statement as an ulticause", async () => {
    const { session } = await startSession(db, { statementId: await idOf("Germs that infect common hosts leave the most copies.") });
    const summary = await endSession(db, session.id, "ulticause");
    expect(summary.ulticause?.text).toBe("Germs that infect common hosts leave the most copies.");
    expect(summary.ulticause?.ulticauseKind).toBe("unknown");
  });

  it("starts a session from typed text and deduplicates it", async () => {
    const { statement } = await startSession(db, { text: "the sky is blue" });
    expect(statement?.id).toBe(await idOf("The sky is blue."));
  });
});

describe("loops and cycles", () => {
  it("detects that an edge would close a loop and still inserts it", async () => {
    const a = await idOf("Heat pushes atoms farther apart.");
    const b = await idOf("Hotter rock is less dense than cooler rock.");
    // a explains b already; b → a closes a loop.
    expect(await closesCycle(db, b, a)).toBe(true);
    const e = await upsertEdge(db, { causeId: b, effectId: a, origin: "user", propose: true });
    expect(e.closesCycle).toBe(true);
  });

  it("ends a chain with reason 'loop' when it returns to a visited statement", async () => {
    // The loop edge above makes "Hotter rock is less dense" a candidate explanation of "Heat pushes atoms...".
    const { session } = await startSession(db, { statementId: await idOf("Hotter rock is less dense than cooler rock.") });
    let c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    await pick(db, session.id, c.candidates.find((x) => x.text === "Heat pushes atoms farther apart.")!.index);
    c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    const back = c.candidates.find((x) => x.text === "Hotter rock is less dense than cooler rock.")!;
    const p = await pick(db, session.id, back.index);
    expect(p.ended && p.endReason).toBe("loop");
  });
});

describe("admin merge", () => {
  it("merges a duplicate: moves edges and aliases, adds pick counts, keeps the row", async () => {
    const survivor = await idOf("Electron clouds resist overlapping.");
    const [dup] = await db.insert(statements).values({ text: "Electron clouds resist overlapping each other.", origin: "ai" }).returning();
    const effect = await idOf("Atoms resist squeezing more than stretching.");
    await upsertEdge(db, { causeId: dup.id, effectId: effect, origin: "ai", pick: true, propose: true });
    const [before] = await db.select().from(edges).where(sql`${edges.causeId} = ${survivor} and ${edges.effectId} = ${effect}`);
    await mergeStatements(db, dup.id, survivor);
    const [after] = await db.select().from(edges).where(sql`${edges.causeId} = ${survivor} and ${edges.effectId} = ${effect}`);
    expect(after.pickCount).toBe(before.pickCount + 1);
    const [merged] = await db.select().from(statements).where(eq(statements.id, dup.id));
    expect(merged.status).toBe("merged");
    expect(merged.mergedInto).toBe(survivor);
    const view = await statementWithLinks(db, dup.id);
    expect(view?.statement.id).toBe(survivor);
    expect(view?.aliases).toContain("Electron clouds resist overlapping each other.");
  });
});

describe("milestone 6: fingerprints", () => {
  it("gives two players with different habits clearly different fingerprints", async () => {
    const physicsPath = [
      "Humans lost most of their body hair.",
      "Less body hair let human ancestors sweat off heat.",
      "East African forests shrank into open grassland.",
      "Rising East African highlands dried the climate.",
    ];
    const religionPath = [
      "According to Abrahamic tradition, God wants bodies covered.",
      "According to Abrahamic tradition, God clothed Adam and Eve.",
    ];
    const p1 = await playPath("People wear clothes.", physicsPath);
    await endSession(db, p1.sessionId, "quit");
    await playPath("People wear clothes.", physicsPath, p1.userId).then((s) => endSession(db, s.sessionId, "quit"));

    const p2 = await playPath("People wear clothes.", religionPath);
    await endSession(db, p2.sessionId, "ulticause");

    const f1 = (await fingerprint(db, p1.userId))!;
    const f2 = (await fingerprint(db, p2.userId))!;
    expect(f1.branchShare[0].branch).toBe("evolution");
    expect(f2.branchShare[0].branch).toBe("religion");
    expect(f1.framedShare).toBe(0);
    expect(f2.framedShare).toBe(1);
    expect(f1.averageDepth).toBe(4);
    expect(f2.averageDepth).toBe(2);
    expect(f2.ulticauses).toEqual([{ kind: "unknown", count: 1 }]);
    expect(f1.ulticauses).toEqual([]);
  });
});

describe("summary", () => {
  it("reports an in-progress session", async () => {
    const { session } = await startSession(db, { statementId: await idOf("The sky is blue.") });
    const s = await sessionSummary(db, session.id);
    expect(s.ended).toBe(false);
    expect(s.depth).toBe(0);
  });
});

describe("steering toward roots", () => {
  it("ranks graph cards by steps to a root and reports the distance", async () => {
    const { session } = await startSession(db, { statementId: await idOf("People wear clothes.") });
    const c = await getCandidates(db, session.id);
    if (c.noDeeper) throw new Error("unexpected end");
    const known = c.candidates.filter((x) => x.stepsToRoot !== null).map((x) => x.stepsToRoot!);
    expect(known.length).toBeGreaterThanOrEqual(3);
    expect([...known].sort((a, b) => a - b)).toEqual(known);
    expect(c.candidates[0].stepsToRoot).toBe(Math.min(...known));
    // Chain 3: "Societies have rules…" is 6 more whys from its logical-truth root.
    const society = c.candidates.find((x) => x.text === "Societies have rules about covering the body.");
    expect(society?.stepsToRoot).toBe(6);
  });

  it("ends the chain as soon as it reaches a statement already marked as a root", async () => {
    const { session } = await startSession(db, { statementId: await idOf("Causes always come before effects.") });
    const c = await getCandidates(db, session.id);
    expect(c.noDeeper && c.ulticauseKind).toBe("physical_axiom");
  });
});

describe("cost: caching and skipped calls", () => {
  /** Runs fn with a provider that counts calls per prompt. */
  async function counting<T>(fn: () => Promise<T>) {
    const calls: Record<string, number> = {};
    setLlmProvider({
      name: "mock",
      complete: (prompt, input) => {
        calls[prompt.name] = (calls[prompt.name] ?? 0) + 1;
        return mockProvider.complete(prompt, input);
      },
    });
    try {
      return { result: await fn(), calls };
    } finally {
      setLlmProvider(null);
    }
  }

  it("reuses another session's AI cards for the same statement, with fresh graph matches", async () => {
    const start = await idOf("Societies have rules about covering the body.");
    const first = await startSession(db, { statementId: start });
    const a = await getCandidates(db, first.session.id);
    if (a.noDeeper) throw new Error("unexpected end");
    const aiCard = a.candidates.find((x) => x.source === "ai" && !x.inGraph)!;
    // Someone adds that exact explanation to the graph in the meantime.
    await resolveClaim(db, { text: aiCard.text }, { origin: "user" });

    const second = await startSession(db, { statementId: start });
    const { result: b, calls } = await counting(() => getCandidates(db, second.session.id));
    if (b.noDeeper) throw new Error("unexpected end");
    expect(calls["generate-explanations"] ?? 0).toBe(0);
    const again = b.candidates.find((x) => x.text === aiCard.text)!;
    expect(again.inGraph).toBe(true);

    // An unpicked card that is in the graph still gets a proposal edge.
    const other = b.candidates.find((x) => x.index !== again.index)!;
    await pick(db, second.session.id, other.index);
    const [e] = await rows<{ pick_count: number; proposal_count: number }>(
      db,
      sql`select e.pick_count, e.proposal_count from edges e join statements s on s.id = e.cause_id
           where s.text = ${aiCard.text} and e.effect_id = ${start}::uuid`,
    );
    expect(e).toEqual({ pick_count: 0, proposal_count: 1 });
  });

  it("calls the model again when the cache is off", async () => {
    process.env.CANDIDATE_CACHE_HOURS = "0";
    try {
      const { session } = await startSession(db, { statementId: await idOf("Societies have rules about covering the body.") });
      const { calls } = await counting(() => getCandidates(db, session.id));
      expect(calls["generate-explanations"]).toBe(1);
    } finally {
      delete process.env.CANDIDATE_CACHE_HOURS;
    }
  });

  it("skips the split call only for plainly single claims", () => {
    expect(looksAtomic("Shorter wavelengths scatter more strongly off small particles.")).toBe(true);
    expect(looksAtomic("Humans lack fur, so they need clothes.")).toBe(false);
    expect(looksAtomic("Light scatters because air molecules are small.")).toBe(false);
    expect(looksAtomic("It keeps the body warm.")).toBe(false);
    expect(looksAtomic("That is what more means.")).toBe(false);
    expect(looksAtomic("Attention and conflict are costly.")).toBe(false);
    expect(looksAtomic("Rules exist. People follow rules.")).toBe(false);
  });

  it("answers a repeated deterministic call from memory", async () => {
    clearLlmMemo();
    const text = "Humans lack fur, so humans need clothes for warmth.";
    const { calls } = await counting(async () => {
      const { analyzeText } = await import("../lib/dedup");
      await analyzeText(db, text);
      await analyzeText(db, text);
    });
    expect(calls["split-claims"]).toBe(1);
  });
});

describe("hybrid: free caps, graph-only fallback, player keys", () => {
  const PLAYER_KEY = "sk-ant-test-0000000000000000000000";
  const inRequest = <T,>(fn: () => Promise<T>, apiKey: string | null = null) =>
    runWithLlmContext({ apiKey, subjects: new Set([ipSubject("203.0.113.7")]) }, fn);

  async function withEnv<T>(env: Record<string, string>, fn: () => Promise<T>) {
    Object.assign(process.env, env);
    try {
      return await fn();
    } finally {
      for (const k of Object.keys(env)) delete process.env[k];
    }
  }

  it("falls back to graph-only play when a player's free turns are used up", async () => {
    await withEnv({ FREE_AI_TURNS_PER_PLAYER: "1", CANDIDATE_CACHE_HOURS: "0" }, async () => {
      // Turn 1 is free and fresh.
      const first = await inRequest(() => startSession(db, { text: "Kites rise on steady wind." }));
      const a = await inRequest(() => getCandidates(db, first.session.id));
      if (a.noDeeper) throw new Error("unexpected end");
      expect(a.aiUnavailable).toBe(false);
      expect(a.candidates.some((x) => x.source === "ai")).toBe(true);
      expect(a.ai).toMatchObject({ source: "off", freeTurnsLeft: 0 }); // that was the last free one

      // Same player, new statement with nothing in the graph: no cards, no turn saved.
      const second = await inRequest(() => startSession(db, { text: "Gliders stay aloft in thermals.", userId: first.user.id }));
      const b = await inRequest(() => getCandidates(db, second.session.id));
      if (b.noDeeper) throw new Error("unexpected end");
      expect(b).toMatchObject({ aiUnavailable: true, candidates: [], turnId: null, ai: { source: "off" } });
      expect(await db.select().from(turns).where(eq(turns.sessionId, second.session.id))).toEqual([]);

      // A statement the graph already explains still plays, from the graph only.
      const clothes = await idOf("People wear clothes.");
      const third = await inRequest(() => startSession(db, { statementId: clothes, userId: first.user.id }));
      const c = await inRequest(() => getCandidates(db, third.session.id));
      if (c.noDeeper) throw new Error("unexpected end");
      expect(c.aiUnavailable).toBe(true);
      expect(c.candidates.length).toBeGreaterThan(0);
      expect(c.candidates.every((x) => x.source === "graph")).toBe(true);
    });
  });

  it("the IP cap applies across new anonymous players", async () => {
    await withEnv({ FREE_AI_TURNS_PER_PLAYER: "1", CANDIDATE_CACHE_HOURS: "0" }, async () => {
      // The previous test used this IP's one free turn; a fresh player id does not reset it.
      const s = await inRequest(() => startSession(db, { text: "Paper planes glide downward." }));
      const r = await inRequest(() => getCandidates(db, s.session.id));
      expect(!r.noDeeper && r.aiUnavailable).toBe(true);
    });
  });

  it("a player's own key bypasses the caps and is metered separately", async () => {
    await withEnv({ FREE_AI_TURNS_PER_PLAYER: "0", CANDIDATE_CACHE_HOURS: "0" }, async () => {
      setLlmProvider(mockProvider); // stands in for Claude with the player's key
      try {
        const s = await inRequest(() => startSession(db, { text: "Balloons float in denser air." }), PLAYER_KEY);
        const r = await inRequest(() => getCandidates(db, s.session.id), PLAYER_KEY);
        if (r.noDeeper) throw new Error("unexpected end");
        expect(r.aiUnavailable).toBe(false);
        expect(r.ai.source).toBe("player");
        expect(r.candidates.some((x) => x.source === "ai")).toBe(true);
        const rows = await db.select().from(llmUsage).where(eq(llmUsage.subject, `user:${s.user.id}`));
        expect(rows.find((u) => u.keySource === "player")?.turns).toBe(1);
        expect(rows.find((u) => u.keySource === "owner")).toBeUndefined();
      } finally {
        setLlmProvider(null);
      }
    });
  });

  it("records free usage per player, per hashed IP and for the site", async () => {
    const rows = await db.select().from(llmUsage);
    const owner = rows.filter((u) => u.keySource === "owner");
    expect(owner.find((u) => u.subject === "site")?.turns).toBeGreaterThanOrEqual(1);
    expect(owner.some((u) => u.subject.startsWith("user:"))).toBe(true);
    expect(owner.some((u) => u.subject === ipSubject("203.0.113.7"))).toBe(true);
    expect(rows.some((u) => u.subject.includes("203.0.113.7"))).toBe(false);
  });

  it("rejects a malformed player key before calling the model", async () => {
    const req = new Request("http://localhost/api/sessions", { headers: { "x-anthropic-key": "not-a-key" } });
    const res = await handle(async () => ({ ok: true }), req);
    expect(res.status).toBe(400);
  });
});
