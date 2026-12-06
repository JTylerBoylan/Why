// Small helpers shared by the route handlers.
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type Db } from "./db/client";
import { BudgetExceededError, LlmError, PlayerKeyError } from "./llm";
import { runWithLlmContext, type LlmContext } from "./llm/context";
import { PlayError } from "./play";
import { ipSubject } from "./usage";
import { allowRequest } from "./rate-limit";

export const uuid = z.uuid();

/** Header a player's own Anthropic key arrives in. Never logged or stored. */
export const PLAYER_KEY_HEADER = "x-anthropic-key";
const KEY_SHAPE = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

/**
 * The client's address. Behind a proxy (any real deployment) it is the first
 * X-Forwarded-For hop; set TRUST_PROXY=0 when the app faces the internet
 * directly, since clients could then forge the header.
 */
function clientIp(req: Request): string | null {
  if (process.env.TRUST_PROXY === "0") return null;
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || null;
}

/** The caller's key (if any) and IP-based usage subject for the free caps. */
function contextFor(req: Request): LlmContext {
  const key = req.headers.get(PLAYER_KEY_HEADER)?.trim() || null;
  if (key && !KEY_SHAPE.test(key)) throw new PlayError("That does not look like an Anthropic API key (it should start with sk-ant-).");
  const subjects = new Set<string>();
  const ip = clientIp(req);
  if (ip) {
    if (!allowRequest(ip)) throw new PlayError("Too many requests. Wait a minute and try again.", 429);
    subjects.add(ipSubject(ip));
  }
  return { apiKey: key, subjects };
}

/**
 * Runs a route handler and turns errors into JSON responses. Pass the request
 * for routes that call the model, so the player's key and the caps apply.
 */
export async function handle(fn: (db: Db) => Promise<unknown>, req?: Request): Promise<NextResponse> {
  try {
    const db = await getDb();
    const run = () => fn(db);
    return NextResponse.json(await (req ? runWithLlmContext(contextFor(req), run) : run()));
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "invalid input", details: z.prettifyError(err) }, { status: 400 });
    }
    if (err instanceof PlayError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof PlayerKeyError) {
      return NextResponse.json({ error: err.message, code: "player_key" }, { status: err.status === 402 ? 402 : 400 });
    }
    if (err instanceof BudgetExceededError) {
      return NextResponse.json(
        { error: "Today's free AI turns are used up. Add your own Anthropic key to keep getting fresh explanations.", code: "budget" },
        { status: 429 },
      );
    }
    if (err instanceof LlmError) {
      console.error(err);
      return NextResponse.json(
        { error: `The AI step "${err.promptName}" failed: ${err.message}. Try again in a moment.` },
        { status: 502 },
      );
    }
    console.error(err);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}

export async function jsonBody(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new PlayError("request body must be JSON");
  }
}

export function notFound(what: string): never {
  throw new PlayError(`${what} not found`, 404);
}
