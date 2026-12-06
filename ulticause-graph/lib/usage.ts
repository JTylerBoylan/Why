// Daily Claude usage and the free-play caps (see config.freeTurns*).
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { llmUsage } from "./db/schema";
import { config } from "./config";

export type KeySource = "owner" | "player";

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A stable, salted hash: the usage table never holds a raw IP address. */
export function ipSubject(ip: string): string {
  return `ip:${createHash("sha256").update(`${config.usageSalt}:${ip}`).digest("hex").slice(0, 24)}`;
}

/** Adds one call (and its tokens) to each subject and to the site total. */
export async function recordUsage(
  db: Db,
  subjects: Iterable<string>,
  keySource: KeySource,
  usage: { turns: number; calls: number; inputTokens: number; outputTokens: number },
) {
  const day = today();
  for (const subject of new Set(["site", ...subjects])) {
    await db
      .insert(llmUsage)
      .values({ day, subject, keySource, ...usage })
      .onConflictDoUpdate({
        target: [llmUsage.day, llmUsage.subject, llmUsage.keySource],
        set: {
          turns: sql`${llmUsage.turns} + ${usage.turns}`,
          calls: sql`${llmUsage.calls} + ${usage.calls}`,
          inputTokens: sql`${llmUsage.inputTokens} + ${usage.inputTokens}`,
          outputTokens: sql`${llmUsage.outputTokens} + ${usage.outputTokens}`,
        },
      });
  }
}

export type Budget = {
  /** Free AI turns left today for this player (the tightest of player, IP and site). */
  turnsLeft: number;
  /** Free split/same-claim calls left today. */
  callsLeft: number;
};

/** What the server's key still allows today for these subjects. */
export async function freeBudget(db: Db, subjects: Iterable<string>): Promise<Budget> {
  const list = [...new Set(subjects)];
  const used = await db
    .select({ subject: llmUsage.subject, turns: llmUsage.turns, calls: llmUsage.calls })
    .from(llmUsage)
    .where(and(eq(llmUsage.day, today()), eq(llmUsage.keySource, "owner"), inArray(llmUsage.subject, ["site", ...list])));
  const get = (s: string) => used.find((u) => u.subject === s) ?? { turns: 0, calls: 0 };
  const perTurn = config.freeCallsPerTurn;
  const limits = [
    { subject: "site", turns: config.freeTurnsSite },
    ...list.map((subject) => ({ subject, turns: config.freeTurnsPerPlayer })),
  ];
  let turnsLeft = Number.POSITIVE_INFINITY;
  let callsLeft = Number.POSITIVE_INFINITY;
  for (const l of limits) {
    const u = get(l.subject);
    turnsLeft = Math.min(turnsLeft, l.turns - u.turns);
    callsLeft = Math.min(callsLeft, l.turns * perTurn - u.calls);
  }
  return { turnsLeft: Math.max(0, turnsLeft), callsLeft: Math.max(0, callsLeft) };
}
