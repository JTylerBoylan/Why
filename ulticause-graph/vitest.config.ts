import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      DATABASE_URL: "pglite:memory",
      LLM_PROVIDER: "mock",
      EMBEDDING_MODEL: "hash",
      LOG_DISABLED: "1",
    },
  },
});
