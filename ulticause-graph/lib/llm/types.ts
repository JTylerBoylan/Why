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

/** A model provider. Returns raw (unvalidated) output; validation happens in lib/llm. */
export interface LlmProvider {
  readonly name: string;
  complete<I, O>(prompt: PromptDefinition<I, O>, input: I): Promise<unknown>;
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
