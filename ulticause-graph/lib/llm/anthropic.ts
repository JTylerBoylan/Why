// Claude provider. Uses structured outputs so the response is JSON matching the
// prompt's schema; lib/llm still validates it (and retries once) either way.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config";
import { LlmError, type LlmProvider, type PromptDefinition } from "./types";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  // With no explicit key the SDK resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN
  // or an `ant auth login` profile.
  client ??= config.llmApiKey ? new Anthropic({ apiKey: config.llmApiKey }) : new Anthropic();
  return client;
}

export const anthropicProvider: LlmProvider = {
  name: "anthropic",
  async complete<I, O>(prompt: PromptDefinition<I, O>, input: I): Promise<unknown> {
    const model = config.modelFor(prompt.name);
    const response = await getClient().beta.messages.parse({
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
