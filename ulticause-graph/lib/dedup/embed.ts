// Embeddings for similarity search. Default: a local sentence-embedding model
// via transformers.js (no API key needed; downloads ~90 MB on first use).
// "hash" is a deterministic bag-of-words embedder for offline tests only.
import { createHash } from "node:crypto";
import { config } from "../config";
import { contentWords } from "./traps";

type Embedder = (texts: string[]) => Promise<number[][]>;

const globalForEmbed = globalThis as unknown as { __ulticauseEmbedder?: Promise<Embedder> };

function normalize(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function hashEmbedder(dim: number): Embedder {
  return async (texts) =>
    texts.map((text) => {
      const v = new Array<number>(dim).fill(0);
      const words = contentWords(text);
      const features = [...words, ...words.slice(1).map((w, i) => `${words[i]}_${w}`)];
      for (const f of features) {
        const h = createHash("md5").update(f).digest();
        const idx = h.readUInt32LE(0) % dim;
        v[idx] += h[4] & 1 ? 1 : -1;
      }
      return normalize(v);
    });
}

async function localEmbedder(model: string): Promise<Embedder> {
  const { pipeline, env } = await import("@huggingface/transformers");
  if (config.embeddingCacheDir) env.cacheDir = config.embeddingCacheDir;
  const extract = await pipeline("feature-extraction", model, { dtype: "fp32" });
  return async (texts) => {
    const out = await extract(texts, { pooling: "mean", normalize: true });
    return out.tolist() as number[][];
  };
}

function getEmbedder(): Promise<Embedder> {
  if (!globalForEmbed.__ulticauseEmbedder) {
    const model = config.embeddingModel;
    globalForEmbed.__ulticauseEmbedder = (
      model === "hash" ? Promise.resolve(hashEmbedder(config.embeddingDim)) : localEmbedder(model)
    ).catch((err) => {
      globalForEmbed.__ulticauseEmbedder = undefined;
      throw err;
    });
  }
  return globalForEmbed.__ulticauseEmbedder;
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const vectors = await (await getEmbedder())(texts);
  for (const v of vectors) {
    if (v.length !== config.embeddingDim) {
      throw new Error(
        `embedding model "${config.embeddingModel}" returned ${v.length} dimensions; the database expects ${config.embeddingDim}`,
      );
    }
  }
  return vectors;
}

export async function embedOne(text: string): Promise<number[]> {
  return (await embed([text]))[0];
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
