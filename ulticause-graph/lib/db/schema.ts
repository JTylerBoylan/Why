// Data model from the project plan ("Data model" section). Ask the project owner
// before changing it.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  primaryKey,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** Must match config.embeddingDim; changing it needs a new migration. */
export const EMBEDDING_DIM = 384;

export const ulticauseKind = pgEnum("ulticause_kind", [
  "physical_axiom",
  "logical_truth",
  "theological",
  "unknown",
]);
export const statementStatus = pgEnum("statement_status", ["active", "merged"]);
export const statementOrigin = pgEnum("statement_origin", ["ai", "user", "seed"]);
export const edgeOrigin = pgEnum("edge_origin", ["ai", "user"]);
export const endReason = pgEnum("end_reason", ["ulticause", "loop", "quit"]);

export const statements = pgTable(
  "statements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    text: text("text").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }),
    domain: text("domain"),
    frame: text("frame"),
    isUlticause: boolean("is_ulticause").notNull().default(false),
    ulticauseKind: ulticauseKind("ulticause_kind"),
    status: statementStatus("status").notNull().default("active"),
    mergedInto: uuid("merged_into"),
    origin: statementOrigin("origin").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("statements_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("statements_text_lower").on(sql`lower(${t.text})`),
  ],
);

export const statementAliases = pgTable(
  "statement_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => statements.id),
    text: text("text").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("aliases_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("aliases_text_lower").on(sql`lower(${t.text})`),
    index("aliases_statement").on(t.statementId),
  ],
);

export const edges = pgTable(
  "edges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    causeId: uuid("cause_id")
      .notNull()
      .references(() => statements.id),
    effectId: uuid("effect_id")
      .notNull()
      .references(() => statements.id),
    branch: text("branch"),
    origin: edgeOrigin("origin").notNull(),
    pickCount: integer("pick_count").notNull().default(0),
    proposalCount: integer("proposal_count").notNull().default(0),
    flagCount: integer("flag_count").notNull().default(0),
    closesCycle: boolean("closes_cycle").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("edges_cause_effect_unique").on(t.causeId, t.effectId),
    check("edges_not_self", sql`${t.causeId} <> ${t.effectId}`),
    index("edges_effect").on(t.effectId),
    index("edges_cause").on(t.causeId),
  ],
);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  handle: text("handle"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  startStatementId: uuid("start_statement_id")
    .notNull()
    .references(() => statements.id),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  endReason: endReason("end_reason"),
});

/** One candidate as shown to the player; stored in turns.offered. */
export type OfferedCandidate = {
  text: string;
  branch: string;
  domain: string | null;
  frame: string | null;
  status: "established" | "leading_hypothesis" | "contested" | null;
  /** Statement this candidate matched in the graph, if any. */
  matchedStatementId: string | null;
  /** Pick count of the existing edge matched → current statement, if any. */
  pickCount: number;
  source: "graph" | "ai";
  /** Extra atomic claims when the candidate was compound (cause → effect order). */
  claims?: { text: string; matchedStatementId: string | null }[];
  links?: { cause: number; effect: number }[];
  /** Steps from the matched statement down to the nearest root, if a route is known. */
  stepsToRoot?: number | null;
  /** Set when the AI says this candidate is itself a root. */
  rootKind?: "physical_axiom" | "logical_truth" | "theological" | "unknown" | null;
  /** Set on the candidate the player picked. */
  chosen?: boolean;
  /** For the pick: the statement the next "Why?" asks about. */
  nextStatementId?: string;
};

export const turns = pgTable(
  "turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id),
    step: integer("step").notNull(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => statements.id),
    offered: jsonb("offered").$type<OfferedCandidate[]>().notNull(),
    chosenEdgeId: uuid("chosen_edge_id").references(() => edges.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("turns_session").on(t.sessionId, t.step)],
);

export const edgeFlags = pgTable(
  "edge_flags",
  {
    edgeId: uuid("edge_id")
      .notNull()
      .references(() => edges.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("edge_flags_edge_user").on(t.edgeId, t.userId)],
);

/**
 * Daily Claude usage, for the free-play caps. One row per day, subject and key
 * source. subject is "site", "user:<uuid>" or "ip:<hash>" (never a raw IP).
 * key_source "owner" is the server's key (capped); "player" is a player's own key.
 * Added with the owner's approval (2026-12-06); not part of the plan's model.
 */
export const llmUsage = pgTable(
  "llm_usage",
  {
    day: date("day").notNull(),
    subject: text("subject").notNull(),
    keySource: text("key_source").notNull(),
    turns: integer("turns").notNull().default(0),
    calls: integer("calls").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.subject, t.keySource] })],
);

export type Statement = typeof statements.$inferSelect;
export type Edge = typeof edges.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Turn = typeof turns.$inferSelect;
export type UlticauseKind = (typeof ulticauseKind.enumValues)[number];
export type EndReason = (typeof endReason.enumValues)[number];
