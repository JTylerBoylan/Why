// Claude provider. Uses structured outputs so the response is JSON matching the
// prompt's schema; lib/llm still validates it (and retries once) either way.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config";
import { LlmError, PlayerKeyError, type CompleteOptions, type LlmProvider, type PromptDefinition } from "./types";

let client: Anthropic | null = null;

function getClient(apiKey?: string | null): Anthropic {
  // A player's own key gets a client for this call only; it is never stored.
  if (apiKey) return new Anthropic({ apiKey, maxRetries: 1 });
  // With no explicit key the SDK resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN
  // or an `ant auth login` profile.
  client ??= config.llmApiKey ? new Anthropic({ apiKey: config.llmApiKey }) : new Anthropic();
  return client;
}

/** Explains a failure caused by the player's key without echoing the key. */
function playerKeyError(err: unknown, promptName: string): PlayerKeyError | null {
  if (!(err instanceof Anthropic.APIError)) return null;
  const messages: Record<number, string> = {
    401: "Anthropic rejected your API key. Check it, or remove it to play on the free turns.",
    403: "Your API key is not allowed to use this model.",
    429: "Your API key hit its rate limit. Wait a moment and try again.",
  };
  if (err.status === 400 && /credit balance/i.test(err.message)) {
    return new PlayerKeyError("Your Anthropic account is out of credit.", promptName, 402);
  }
  const message = err.status ? messages[err.status] : undefined;
  return message ? new PlayerKeyError(message, promptName, err.status!) : null;
}

export const anthropicProvider: LlmProvider = {
  name: "anthropic",
  async complete<I, O>(prompt: PromptDefinition<I, O>, input: I, options: CompleteOptions = {}): Promise<unknown> {
    const model = config.modelFor(prompt.name);
    const request = getClient(options.apiKey).beta.messages.parse({
      model,
      max_tokens: 16000,
      // If a safety classifier declines, the API re-runs the request on a
      // fallback model instead of failing the turn.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user(input) }],
      output_config: {
        format: betaZodOutputFormat(prompt.outputSchema),
        // Stand-in for the plan's "temperature 0": this model rejects sampling
        // parameters, so deterministic prompts run at low effort.
        effort: prompt.deterministic ? "low" : "medium",
      },
    });
    let response: Awaited<typeof request>;
    try {
      response = await request;
    } catch (err) {
      const keyError = options.apiKey ? playerKeyError(err, prompt.name) : null;
      throw keyError ?? err;
    }
    options.onUsage?.({ inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens });
    if (response.stop_reason === "refusal") {
      throw new LlmError(
        `the model declined (${response.stop_details?.category ?? "no category"})`,
        prompt.name,
      );
    }
    if (response.stop_reason === "max_tokens") {
      throw new LlmError("the response hit max_tokens", prompt.name);
    }
    if (response.parsed_output != null) return response.parsed_output;
    // Fall back to the raw text so lib/llm can report what was wrong with it.
    const text = response.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("");
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  },
};
