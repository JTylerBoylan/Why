import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native/WASM packages that must load from node_modules at runtime.
  serverExternalPackages: [
    "@electric-sql/pglite",
    "@electric-sql/pglite-pgvector",
    "@huggingface/transformers",
    "onnxruntime-node",
    "pg",
  ],
  // Migrations are read from disk at runtime.
  outputFileTracingIncludes: { "/api/**": ["./lib/db/migrations/**"] },
};

export default nextConfig;
