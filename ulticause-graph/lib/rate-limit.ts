// A small per-IP limit on routes that can call the model, so one client cannot
// flood the server. In memory: per server instance, reset on restart. The daily
// caps in lib/usage.ts are the durable spending limit.
import { config } from "./config";

const windows = new Map<string, { start: number; count: number }>();

/** True when this IP may make another request now. */
export function allowRequest(ip: string, now = Date.now()): boolean {
  const limit = config.rateLimitPerMinute;
  if (limit <= 0) return true;
  const w = windows.get(ip);
  if (!w || now - w.start >= 60_000) {
    windows.set(ip, { start: now, count: 1 });
    if (windows.size > 50_000) {
      for (const [k, v] of windows) if (now - v.start >= 60_000) windows.delete(k);
    }
    return true;
  }
  w.count++;
  return w.count <= limit;
}
