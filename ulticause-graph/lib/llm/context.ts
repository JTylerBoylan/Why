// Per-request context for model calls: whose key pays, and who is playing.
// Route handlers open it; scripts (seed, eval, simulate) run without one and
// use the server's key with no caps.
import { AsyncLocalStorage } from "node:async_hooks";

export type LlmContext = {
  /** A player's own Anthropic key, sent with their request. Never stored or logged. */
  apiKey: string | null;
  /** Usage subjects for the caps: "user:<uuid>", "ip:<hash>". */
  subjects: Set<string>;
};

const storage = new AsyncLocalStorage<LlmContext>();

export function runWithLlmContext<T>(ctx: LlmContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

export function llmContext(): LlmContext | undefined {
  return storage.getStore();
}

/** Counts this request's calls against a player's daily cap too. */
export function meterUser(userId: string) {
  llmContext()?.subjects.add(`user:${userId}`);
}
