// Append-only JSON-lines logs: every LLM prompt/response and every dedup
// decision, tagged with the session id, so bad merges can be traced.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";

export function logEvent(stream: "llm" | "dedup" | "merge", event: Record<string, unknown>) {
  if (process.env.LOG_DISABLED === "1") return;
  // LOG_DIR=stdout: one JSON line per event on stdout, for hosts that collect
  // container output (their disks are usually temporary).
  if (config.logDir === "stdout") {
    console.log(JSON.stringify({ log: stream, at: new Date().toISOString(), ...event }));
    return;
  }
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    fs.appendFileSync(
      path.join(config.logDir, `${stream}.jsonl`),
      JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n",
    );
  } catch (err) {
    console.warn(`could not write ${stream} log:`, err);
  }
}
