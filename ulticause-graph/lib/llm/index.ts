// The one interface the rest of the app uses: llm.generate(promptName, input, schema).
// Output is validated against the schema; invalid output is retried once, then
// the request fails with a clear error.
import { z } from "zod";
import { config } from "../config";
import { logEvent } from "../log";
import { anthropicProvider } from "./anthropic";
import { mockProvider } from "./mock";
import { prompts, type PromptName } from "./prompts";
import { LlmError, type GenerateOptions, type LlmProvider, type PromptDefinition } from "./types";

export { LlmError } from "./types";

let override: LlmProvider | null = null;

/** Tests and scripts can force a provider. */
export function setLlmProvider(provider: LlmProvider | null) {
  override = provider;
}

export function currentProvider(): LlmProvider {
  if (override) return override;
  return config.llmProvider === "anthropic" ? anthropicProvider : mockProvider;
}

// Deterministic prompts (split, same-claim) get the same answer for the same
// input, so repeats within this process are answered from memory.
const memo = new Map<string, unknown>();

function remember(key: string, value: unknown) {
  const size = config.llmMemoSize;
  if (size <= 0) return;
  memo.delete(key);
  memo.set(key, value);
  while (memo.size > size) memo.delete(memo.keys().next().value!);
}

/** Tests and scripts can start from an empty memo. */
export function clearLlmMemo() {
  memo.clear();
}

async function generate<P extends PromptName, O>(
  promptName: P,
  input: z.input<(typeof prompts)[P]["inputSchema"]>,
  schema: z.ZodType<O>,
  options: GenerateOptions = {},
): Promise<O> {
  const prompt = prompts[promptName] as unknown as PromptDefinition<unknown, O>;
  const parsedInput = prompt.inputSchema.parse(input);
  const provider = currentProvider();
  const memoKey = prompt.deterministic ? `${provider.name}|${config.modelFor(promptName)}|${promptName}|${JSON.stringify(parsedInput)}` : null;
  if (memoKey && memo.has(memoKey)) {
    const hit = memo.get(memoKey) as O;
    remember(memoKey, hit);
    return hit;
  }
  let lastProblem = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    let raw: unknown;
    try {
      raw = await provider.complete(prompt, parsedInput);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logEvent("llm", {
        sessionId: options.sessionId ?? null,
        provider: provider.name,
        prompt: promptName,
        attempt,
        input: parsedInput,
        error: message,
      });
      throw err instanceof LlmError ? err : new LlmError(message, promptName);
    }
    const result = schema.safeParse(raw);
    const problem = result.success
      ? (prompt.check?.(result.data) ?? null)
      : z.prettifyError(result.error);
    logEvent("llm", {
      sessionId: options.sessionId ?? null,
      provider: provider.name,
      model: provider.name === "mock" ? undefined : config.modelFor(promptName),
      prompt: promptName,
      attempt,
      ms: Date.now() - started,
      input: parsedInput,
      system: provider.name === "mock" ? undefined : prompt.system,
      user: provider.name === "mock" ? undefined : prompt.user(parsedInput),
      output: raw,
      invalid: problem,
    });
    if (result.success && !problem) {
      if (memoKey) remember(memoKey, result.data);
      return result.data;
    }
    lastProblem = problem ?? "invalid output";
  }
  throw new LlmError(
    `"${promptName}" returned invalid output twice: ${lastProblem}`,
    promptName,
  );
}

export const llm = { generate };
