import type { z } from "zod";

export type PromptDefinition<I, O> = {
  name: string;
  /**
   * The plan asks for temperature 0 on split and same-claim. The default model
   * (Claude Opus 5.5) rejects sampling parameters, so deterministic prompts run
   * at low effort instead; providers that support temperature use 0.
   */
  deterministic: boolean;
  system: string;
  user: (input: I) => string;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  /** Extra validation a JSON schema cannot express; returns a problem or null. */
  check?: (output: O) => string | null;
};

export type GenerateOptions = {
  /** Logged with every prompt and response so bad merges can be traced. */
  sessionId?: string | null;
};

export type CompleteOptions = {
  /** A player's own API key for this call; the server's key when absent. */
  apiKey?: string | null;
  /** Called with the tokens a call used, for the usage table. */
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
};

/** A model provider. Returns raw (unvalidated) output; validation happens in lib/llm. */
export interface LlmProvider {
  readonly name: string;
  complete<I, O>(prompt: PromptDefinition<I, O>, input: I, options?: CompleteOptions): Promise<unknown>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly promptName: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

/** The server's free AI turns for today are used up and the player has no key. */
export class BudgetExceededError extends LlmError {
  constructor(promptName: string) {
    super("today's free AI turns are used up", promptName);
    this.name = "BudgetExceededError";
  }
}

/** Anthropic rejected the player's own API key. */
export class PlayerKeyError extends LlmError {
  constructor(
    message: string,
    promptName: string,
    readonly status: number,
  ) {
    super(message, promptName);
    this.name = "PlayerKeyError";
  }
}
