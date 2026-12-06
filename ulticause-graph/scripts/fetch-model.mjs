// Downloads the embedding model into EMBEDDING_CACHE_DIR at image build time,
// so containers start without a network fetch. Plain JS: runs without tsx.
import { env, pipeline } from "@huggingface/transformers";

const model = process.env.EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2";
if (process.env.EMBEDDING_CACHE_DIR) env.cacheDir = process.env.EMBEDDING_CACHE_DIR;
const extract = await pipeline("feature-extraction", model, { dtype: "fp32" });
const out = await extract(["warm up"], { pooling: "mean", normalize: true });
console.log(`${model}: ${out.dims.join("x")} cached in ${env.cacheDir}`);
