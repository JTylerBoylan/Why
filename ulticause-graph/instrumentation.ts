// Runs once when the server starts: opens (and migrates) the database and
// loads the embedding model, so the first player does not wait for either.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SKIP_WARMUP === "1") return;
  try {
    const { getDb } = await import("./lib/db/client");
    const { embedOne } = await import("./lib/dedup/embed");
    await getDb();
    await embedOne("warm up");
    console.log("ulticause: database and embedding model ready");
  } catch (err) {
    console.error("ulticause: warm-up failed (the first request will retry):", err);
  }
}
