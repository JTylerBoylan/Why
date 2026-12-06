// Small helpers shared by the route handlers.
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type Db } from "./db/client";
import { LlmError } from "./llm";
import { PlayError } from "./play";

export const uuid = z.uuid();

export async function handle(fn: (db: Db) => Promise<unknown>): Promise<NextResponse> {
  try {
    const db = await getDb();
    return NextResponse.json(await fn(db));
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "invalid input", details: z.prettifyError(err) }, { status: 400 });
    }
    if (err instanceof PlayError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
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
