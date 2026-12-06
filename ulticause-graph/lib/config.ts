// Runtime configuration. Similarity thresholds are configuration, not constants
// (see "Notes for an agent" in the project plan).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Next.js loads .env itself; scripts (seed, eval, merge) load it here.
// Variables already set in the environment win.
try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: use the environment as is.
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function hasAnthropicCredentials(): boolean {
  if (
    process.env.LLM_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    process.env.ANTHROPIC_AUTH_TOKEN ||
    process.env.ANTHROPIC_PROFILE
  ) {
    return true;
  }
  // An `ant auth login` profile, which the SDK picks up on its own.
  const configDir =
    process.env.ANTHROPIC_CONFIG_DIR ||
    path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "anthropic");
  try {
    return fs.readdirSync(path.join(configDir, "credentials")).some((f) => f.endsWith(".json"));
  } catch {
    return false;
  }
}

export const config = {
  /**
   * postgres://... uses a real Postgres server (docker-compose.yml).
   * pglite:<dir> (or unset) uses PGlite, an in-process Postgres with pgvector,
   * stored in that directory. pglite:memory keeps everything in memory (tests).
   */
  get databaseUrl(): string {
    return process.env.DATABASE_URL || "pglite:./.data/pglite";
  },

  /** "anthropic" or "mock". Defaults to anthropic when credentials exist. */
  get llmProvider(): "anthropic" | "mock" {
    const explicit = process.env.LLM_PROVIDER;
    if (explicit === "anthropic" || explicit === "mock") return explicit;
    return hasAnthropicCredentials() ? "anthropic" : "mock";
  },
  get llmModel(): string {
    return process.env.LLM_MODEL || "claude-opus-5-5";
  },
  /**
   * Model for one prompt: LLM_MODEL_<PROMPT_NAME> (e.g. LLM_MODEL_SPLIT_CLAIMS,
   * LLM_MODEL_SAME_CLAIM), else LLM_MODEL. Lets the cheap, frequent prompts run
   * on a smaller model; rerun `npm run eval` before trusting a change.
   */
  modelFor(promptName: string): string {
    const key = `LLM_MODEL_${promptName.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
    return process.env[key] || this.llmModel;
  },
  /** Repeated deterministic calls (split, same-claim) are answered from memory. 0 turns it off. */
  get llmMemoSize(): number {
    return num("LLM_MEMO_SIZE", 5000);
  },
  get llmApiKey(): string | undefined {
    return process.env.LLM_API_KEY || undefined;
  },

  /**
   * Embedding model. "Xenova/all-MiniLM-L6-v2" (default) runs locally through
   * transformers.js; "hash" is a deterministic bag-of-words embedder for
   * offline tests. EMBEDDING_DIM must match the vector(N) column in the
   * migration (384), so changing models with a different size needs a migration.
   */
  get embeddingModel(): string {
    return process.env.EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2";
  },
  get embeddingDim(): number {
    return num("EMBEDDING_DIM", 384);
  },

  dedup: {
    /** At or above: same claim (unless the trap guard objects). */
    get sameThreshold(): number {
      return num("DEDUP_SAME_THRESHOLD", 0.95);
    },
    /** From here up to sameThreshold: ask the LLM same-claim check. */
    get checkThreshold(): number {
      return num("DEDUP_CHECK_THRESHOLD", 0.85);
    },
    /**
     * What the trap guard does with a flagged pair: "route" sends it to the
     * same-claim check (never merged on similarity alone); "block" treats it
     * as a different claim without asking.
     */
    get guardMode(): "route" | "block" {
      return process.env.DEDUP_GUARD_MODE === "block" ? "block" : "route";
    },
    get neighbors(): number {
      return num("DEDUP_NEIGHBORS", 5);
    },
  },

  /** Where LLM prompts/responses and dedup decisions are logged (JSON lines). */
  get logDir(): string {
    return process.env.LOG_DIR || "./logs";
  },

  /** Chains should usually reach a root in about this many whys (steers the AI). */
  get chainTargetDepth(): number {
    return num("CHAIN_TARGET_DEPTH", 8);
  },

  /**
   * What happens to AI cards nobody picked. "gate" (default): only cards that
   * matched a statement already in the graph are saved, as low-weight proposal
   * edges; new AI text stays in the turn record until someone picks it.
   * "keep": every shown card becomes a statement (the plan's original rule).
   */
  get proposals(): "gate" | "keep" {
    return process.env.PROPOSALS === "keep" ? "keep" : "gate";
  },

  /**
   * Fresh AI candidates for a statement are reused for this many hours by
   * later sessions asking about the same statement (no model call). 0 = off.
   */
  get candidateCacheHours(): number {
    return num("CANDIDATE_CACHE_HOURS", 168);
  },

  /** Skip the split call for text that is plainly one claim (no connectives or pronouns). */
  get skipAtomicSplit(): boolean {
    return process.env.SPLIT_SKIP_ATOMIC !== "0";
  },

  /**
   * Free play on the server's key, per UTC day. A "turn" is one fresh set of
   * AI explanations (cached and graph cards are free). Per player and per IP
   * address (stored hashed), and for the whole site. 0 = no free AI turns: only
   * players with their own key get fresh explanations.
   */
  get freeTurnsPerPlayer(): number {
    return num("FREE_AI_TURNS_PER_PLAYER", 30);
  },
  get freeTurnsSite(): number {
    return num("FREE_AI_TURNS_SITE", 1000);
  },
  /** Split and same-claim calls allowed per free turn, against typed-start spam. */
  get freeCallsPerTurn(): number {
    return num("FREE_AI_CALLS_PER_TURN", 10);
  },
  /** Requests per minute per IP to routes that can call the model. 0 = no limit. */
  get rateLimitPerMinute(): number {
    return num("RATE_LIMIT_PER_MINUTE", 30);
  },
  /** Where the embedding model is cached (the Docker image bakes it in here). */
  get embeddingCacheDir(): string | undefined {
    return process.env.EMBEDDING_CACHE_DIR || undefined;
  },

  /** Salt for hashing IP addresses in the usage table. Set it in production. */
  get usageSalt(): string {
    return process.env.USAGE_SALT || "ulticause-dev-salt";
  },

  /** Chains deeper than this are ended by the mock provider. */
  get mockMaxDepth(): number {
    return num("MOCK_MAX_DEPTH", 14);
  },
};
