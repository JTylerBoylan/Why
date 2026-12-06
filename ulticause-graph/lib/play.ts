// The play loop: start a session, get deduplicated candidates for the current
// statement, save the player's pick as an edge, end with a summary.
import { asc, eq } from "drizzle-orm";
import type { Db } from "./db/client";
import {
  sessions,
  turns,
  users,
  type EndReason,
  type OfferedCandidate,
  type Turn,
} from "./db/schema";
import { activeId, analyzeText, resolveClaim, splitShape } from "./dedup";
import { exactKey } from "./dedup/normalize";
import { existingExplanations, refreshEdgeBranch, upsertEdge } from "./graph/edges";
import { getStatement, randomStartStatement, type StatementView } from "./graph/paths";
import { markUlticause, unmarkUlticause } from "./graph/ulticause";
import { knownRoots, nearbyRooted, stepsToRoot } from "./graph/roots";
import { config } from "./config";
import { llm } from "./llm";
import { generateExplanationsOutput } from "./llm/prompts/generate-explanations.schema";

export class PlayError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "PlayError";
  }
}

/* ------------------------------------------------------------------ users */

export async function ensureUser(db: Db, userId?: string | null, handle?: string | null) {
  if (userId) {
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    if (u) return u;
  }
  const [created] = await db
    .insert(users)
    .values({ handle: handle?.trim() || `anon-${Math.random().toString(36).slice(2, 7)}` })
    .returning();
  return created;
}

/* --------------------------------------------------------------- sessions */

export type StartInput = { statementId?: string; text?: string; random?: boolean; userId?: string | null; handle?: string | null };

export async function startSession(db: Db, input: StartInput) {
  const user = await ensureUser(db, input.userId, input.handle);
  let startId: string | null = null;

  if (input.statementId) {
    startId = await activeId(db, input.statementId);
    if (!startId) throw new PlayError("statement not found", 404);
  } else if (input.text?.trim()) {
    const analysis = await analyzeText(db, input.text);
    const shape = splitShape(analysis.claims.length, analysis.links);
    const ids: string[] = [];
    for (const c of analysis.claims) {
      ids.push(
        (await resolveClaim(db, { ...c, matchedStatementId: c.decision.kind === "same" ? c.decision.statementId : null }, { origin: "user" })).statementId,
      );
    }
    for (const l of analysis.links) {
      if (ids[l.cause] !== ids[l.effect]) {
        await upsertEdge(db, { causeId: ids[l.cause], effectId: ids[l.effect], origin: "user", pick: true, propose: true });
      }
    }
    // Start from the claim the rest explains.
    startId = ids[shape.top[0]];
  } else {
    startId = await randomStartStatement(db);
    if (!startId) throw new PlayError("the graph is empty; run the seed script first", 409);
  }

  const [session] = await db.insert(sessions).values({ userId: user.id, startStatementId: startId }).returning();
  return { session, user, statement: await getStatement(db, startId) };
}

async function loadSession(db: Db, sessionId: string) {
  const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!session) throw new PlayError("session not found", 404);
  const sessionTurns = await db.select().from(turns).where(eq(turns.sessionId, sessionId)).orderBy(asc(turns.step));
  return { session, turns: sessionTurns };
}

/** The statement the player is being asked about now. */
function currentStatementId(session: { startStatementId: string }, sessionTurns: Turn[]): string {
  const last = sessionTurns[sessionTurns.length - 1];
  if (!last) return session.startStatementId;
  if (!last.chosenEdgeId) return last.statementId;
  const chosen = last.offered.find((o) => o.chosen);
  return chosen?.nextStatementId ?? last.statementId;
}

/** Statements visited so far, start first. */
function pathIds(session: { startStatementId: string }, sessionTurns: Turn[]): string[] {
  const ids = [session.startStatementId];
  for (const t of sessionTurns) {
    const next = t.offered.find((o) => o.chosen)?.nextStatementId;
    if (next) ids.push(next);
  }
  return ids;
}

/* ------------------------------------------------------------- candidates */

export type CandidateView = {
  index: number;
  text: string;
  branch: string;
  domain: string | null;
  frame: string | null;
  status: OfferedCandidate["status"];
  inGraph: boolean;
  pickCount: number;
  source: OfferedCandidate["source"];
  claims?: string[];
  /** Steps from this explanation down to a known root (0 = it is a root), if known. */
  stepsToRoot: number | null;
  /** Set when the AI says this explanation is itself a root. */
  rootKind: OfferedCandidate["rootKind"];
};

function toView(o: OfferedCandidate, index: number): CandidateView {
  return {
    index,
    text: o.text,
    branch: o.branch,
    domain: o.domain,
    frame: o.frame,
    status: o.status,
    inGraph: Boolean(o.matchedStatementId),
    pickCount: o.pickCount,
    source: o.source,
    claims: o.claims && o.claims.length > 1 ? o.claims.map((c) => c.text) : undefined,
    stepsToRoot: o.rootKind ? 0 : (o.stepsToRoot ?? null),
    rootKind: o.rootKind ?? null,
  };
}

/** Closest to a root first; cards with no known route keep their order. */
function rootRank(o: OfferedCandidate): number {
  if (o.rootKind) return 0;
  return o.stepsToRoot ?? Number.POSITIVE_INFINITY;
}

export async function getCandidates(db: Db, sessionId: string) {
  const { session, turns: sessionTurns } = await loadSession(db, sessionId);
  if (session.endedAt) throw new PlayError("session has ended", 409);
  const currentId = currentStatementId(session, sessionTurns);
  const current = await getStatement(db, currentId);
  if (!current) throw new PlayError("current statement missing", 500);

  // Asking again before picking returns the same cards (no new model call).
  const last = sessionTurns[sessionTurns.length - 1];
  if (last && !last.chosenEdgeId && last.statementId === currentId) {
    return { turnId: last.id, step: last.step, statement: current, candidates: last.offered.map(toView), noDeeper: false as const };
  }

  // A statement already marked as a root ends the chain: no model call needed.
  if (current.isUlticause) {
    const summary = await endSession(db, sessionId, "ulticause");
    return { noDeeper: true as const, ulticauseKind: current.ulticauseKind ?? "unknown", statement: current, summary };
  }

  // 1. Existing explanations first, so popular answers reappear.
  const existing = await existingExplanations(db, currentId, 5);
  const path = pathIds(session, sessionTurns);
  const chainTexts = await textsFor(db, path.slice(0, -1).slice(-5));
  // Roots and already-rooted statements nearby, so the chain can converge.
  const [roots, nearby] = await Promise.all([knownRoots(db, 12), nearbyRooted(db, currentId, 6)]);

  // 2. Fresh candidates from the model, told what is already there.
  const ai = await llm.generate(
    "generate-explanations",
    {
      statement: current.text,
      chain: chainTexts,
      existing: existing.map((e) => ({ text: e.text, branch: e.branch, pick_count: e.pick_count })),
      graph_ulticause_kind: current.isUlticause ? (current.ulticauseKind as never) : null,
      depth: sessionTurns.filter((t) => t.chosenEdgeId).length,
      target_depth: config.chainTargetDepth,
      known_roots: roots.map((r) => ({ text: r.text, kind: r.kind })),
      nearby_rooted: nearby.map((n) => ({ text: n.text, steps_to_root: n.steps_to_root })),
    },
    generateExplanationsOutput,
    { sessionId },
  );

  const offered: OfferedCandidate[] = existing.map((e) => ({
    text: e.text,
    branch: e.branch ?? "unlabeled",
    domain: e.domain,
    frame: e.frame,
    status: null,
    matchedStatementId: e.cause_id,
    pickCount: e.pick_count,
    source: "graph",
  }));

  // 3. Split and match every fresh candidate before showing it.
  for (const c of ai.candidates) {
    const analysis = await analyzeText(db, c.text, { sessionId });
    const shape = splitShape(analysis.claims.length, analysis.links);
    const topClaim = analysis.claims[shape.top[0]];
    const matchedId = topClaim.decision.kind === "same" ? topClaim.decision.statementId : null;
    if (matchedId === currentId) continue; // a statement cannot explain itself
    if (matchedId && offered.some((o) => o.matchedStatementId === matchedId)) continue; // already on a card
    if (offered.some((o) => exactKey(o.text) === exactKey(topClaim.text))) continue;
    const pickCount = matchedId ? (existing.find((e) => e.cause_id === matchedId)?.pick_count ?? 0) : 0;
    offered.push({
      text: analysis.claims.length > 1 ? c.text : topClaim.text,
      branch: c.branch,
      domain: c.domain,
      frame: c.frame,
      status: c.status,
      matchedStatementId: matchedId,
      pickCount,
      source: "ai",
      rootKind: c.root_kind,
      claims:
        analysis.claims.length > 1
          ? analysis.claims.map((cl) => ({
              text: cl.text,
              matchedStatementId: cl.decision.kind === "same" ? cl.decision.statementId : null,
            }))
          : undefined,
      links: analysis.links.length ? analysis.links : undefined,
    });
  }

  // Rank cards by how close they are to a root, so the shortest route comes first.
  const distances = await stepsToRoot(
    db,
    offered.flatMap((o) => (o.matchedStatementId ? [o.matchedStatementId] : [])),
  );
  for (const o of offered) {
    o.stepsToRoot = o.matchedStatementId ? (distances.get(o.matchedStatementId) ?? null) : null;
  }
  offered.sort((a, b) => {
    const x = rootRank(a);
    const y = rootRank(b);
    return x === y ? 0 : x < y ? -1 : 1;
  });

  // 4. Nothing deeper is known: end the chain at an ulticause.
  if (offered.length === 0) {
    const kind = ai.ulticause_kind ?? "unknown";
    await markUlticause(db, currentId, kind);
    const summary = await endSession(db, sessionId, "ulticause");
    return { noDeeper: true as const, ulticauseKind: kind, statement: await getStatement(db, currentId), summary };
  }

  const [turn] = await db
    .insert(turns)
    .values({ sessionId, step: sessionTurns.length + 1, statementId: currentId, offered })
    .returning();
  return {
    turnId: turn.id,
    step: turn.step,
    statement: current,
    candidates: offered.map(toView),
    noDeeper: false as const,
    modelSaysNoDeeper: ai.no_deeper_explanation,
  };
}

async function textsFor(db: Db, ids: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const s = await getStatement(db, id);
    if (s) out.push(s.text);
  }
  return out;
}

/* ------------------------------------------------------------------- pick */

export async function pick(db: Db, sessionId: string, index: number) {
  const { session, turns: sessionTurns } = await loadSession(db, sessionId);
  if (session.endedAt) throw new PlayError("session has ended", 409);
  const turn = sessionTurns[sessionTurns.length - 1];
  if (!turn || turn.chosenEdgeId) throw new PlayError("ask for candidates before picking", 409);
  if (!Number.isInteger(index) || index < 0 || index >= turn.offered.length) {
    throw new PlayError(`index must be between 0 and ${turn.offered.length - 1}`);
  }
  const effectId = turn.statementId;
  const ctx = { sessionId };

  const offered: OfferedCandidate[] = turn.offered.map((o) => ({ ...o }));
  let chosenEdgeId: string | null = null;
  let nextStatementId: string | null = null;
  let closesCycle = false;

  // Every shown candidate is saved: the pick as a picked edge, the rest as
  // low-weight proposals so untaken branches stay visible.
  for (let i = 0; i < offered.length; i++) {
    const o = offered[i];
    const isChosen = i === index;
    const claims = o.claims?.length ? o.claims : [{ text: o.text, matchedStatementId: o.matchedStatementId }];
    const links = o.links ?? [];
    const ids: string[] = [];
    for (const c of claims) {
      const { statementId } = await resolveClaim(
        db,
        { text: c.text, matchedStatementId: c.matchedStatementId },
        { origin: o.source === "graph" ? "user" : "ai", domain: o.domain, frame: o.frame },
        ctx,
      );
      c.matchedStatementId = statementId;
      ids.push(statementId);
    }
    const shape = splitShape(ids.length, links);
    for (const l of links) {
      if (ids[l.cause] === ids[l.effect]) continue;
      await upsertEdge(db, { causeId: ids[l.cause], effectId: ids[l.effect], branch: o.branch, origin: "ai", pick: isChosen, propose: true });
    }
    let firstEdgeId: string | null = null;
    for (const t of shape.top) {
      if (ids[t] === effectId) continue;
      const edge = await upsertEdge(db, {
        causeId: ids[t],
        effectId,
        branch: o.branch,
        origin: o.source === "graph" ? "user" : "ai",
        pick: isChosen,
        propose: true,
      });
      firstEdgeId ??= edge.id;
      if (isChosen && edge.closesCycle) closesCycle = true;
    }
    o.matchedStatementId = ids[shape.top[0]];
    if (o.claims) o.claims = claims;
    if (isChosen) {
      if (!firstEdgeId) throw new PlayError("that candidate restates the current statement", 409);
      chosenEdgeId = firstEdgeId;
      nextStatementId = ids[shape.focus];
      o.chosen = true;
      o.nextStatementId = nextStatementId;
    }
  }

  await db.update(turns).set({ offered, chosenEdgeId }).where(eq(turns.id, turn.id));
  // A pick the AI called a root becomes an ulticause, so the next step ends the chain.
  const chosenRootKind = offered[index].rootKind;
  if (chosenRootKind) await markUlticause(db, nextStatementId!, chosenRootKind);
  await refreshEdgeBranch(db, chosenEdgeId!);
  // The statement now has a picked explanation, so it is no longer a sink.
  await unmarkUlticause(db, effectId);

  const visited = pathIds(session, sessionTurns.slice(0, -1));
  const next = await getStatement(db, nextStatementId!);
  if (visited.includes(nextStatementId!) || closesCycle) {
    const summary = await endSession(db, sessionId, "loop");
    return { edgeId: chosenEdgeId, nextStatement: next, closesCycle, ended: true as const, endReason: "loop" as const, summary };
  }
  return { edgeId: chosenEdgeId, nextStatement: next, closesCycle, ended: false as const };
}

/* -------------------------------------------------------------------- end */

export async function endSession(db: Db, sessionId: string, reason: EndReason) {
  const { session, turns: sessionTurns } = await loadSession(db, sessionId);
  if (!session.endedAt) {
    if (reason === "ulticause") {
      // The player says no deeper reason is known.
      const currentId = currentStatementId(session, sessionTurns);
      await markUlticause(db, currentId, "unknown");
    }
    await db.update(sessions).set({ endedAt: new Date(), endReason: reason }).where(eq(sessions.id, sessionId));
  }
  return sessionSummary(db, sessionId);
}

/* ---------------------------------------------------------------- summary */

export type ChainSummary = {
  sessionId: string;
  userId: string;
  endReason: EndReason | null;
  ended: boolean;
  start: StatementView;
  path: (StatementView & { branch: string | null })[];
  ulticause: StatementView | null;
  depth: number;
  branchesNotTaken: { step: number; statementText: string; text: string; branch: string; pickCount: number }[];
  branchesTaken: string[];
};

export async function sessionSummary(db: Db, sessionId: string): Promise<ChainSummary> {
  const { session, turns: sessionTurns } = await loadSession(db, sessionId);
  const start = await getStatement(db, session.startStatementId);
  if (!start) throw new PlayError("start statement missing", 500);

  const path: ChainSummary["path"] = [{ ...start, branch: null }];
  const branchesNotTaken: ChainSummary["branchesNotTaken"] = [];
  const branchesTaken: string[] = [];
  for (const t of sessionTurns) {
    const chosen = t.offered.find((o) => o.chosen);
    const asked = await getStatement(db, t.statementId);
    for (const o of t.offered) {
      if (o.chosen) continue;
      branchesNotTaken.push({ step: t.step, statementText: asked?.text ?? "", text: o.text, branch: o.branch, pickCount: o.pickCount });
    }
    if (chosen?.nextStatementId) {
      const s = await getStatement(db, chosen.nextStatementId);
      if (s) path.push({ ...s, branch: chosen.branch });
      branchesTaken.push(chosen.branch);
    }
  }
  const last = path[path.length - 1];
  return {
    sessionId,
    userId: session.userId,
    endReason: session.endReason,
    ended: Boolean(session.endedAt),
    start,
    path,
    ulticause: session.endReason === "ulticause" && last.isUlticause ? last : null,
    depth: path.length - 1,
    branchesNotTaken,
    branchesTaken,
  };
}

export async function sessionState(db: Db, sessionId: string) {
  const { session, turns: sessionTurns } = await loadSession(db, sessionId);
  const current = await getStatement(db, currentStatementId(session, sessionTurns));
  return { session, current, summary: await sessionSummary(db, sessionId) };
}
