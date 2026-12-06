// Plays a chain through the HTTP API, like a player with curl would.
// Usage: npm run play:test -- [--steps 10] [--start "The sky is blue."] [--prefer graph|ai] [--base http://localhost:3000]
const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = arg("base", process.env.BASE_URL || "http://localhost:3000");
const steps = Number(arg("steps", "10"));
const start = arg("start", "");
const prefer = arg("prefer", "ai");

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

const started = await call("POST", "/api/sessions", start ? { text: start } : { random: true });
console.log(`session ${started.sessionId} (player ${started.handle})`);
console.log(`0. ${started.statement.text}`);

let picked = 0;
for (let step = 1; step <= steps; step++) {
  const c = await call("POST", `/api/sessions/${started.sessionId}/candidates`);
  if (c.noDeeper) {
    console.log(`   ⊥ no deeper explanation (${c.ulticauseKind}); chain ends`);
    break;
  }
  const cards: { index: number; text: string; branch: string; source: string; pickCount: number }[] = c.candidates;
  const choice = cards.find((x) => x.source === prefer) ?? cards[0];
  const p = await call("POST", `/api/sessions/${started.sessionId}/pick`, { index: choice.index });
  picked++;
  console.log(`${step}. [${choice.branch}${choice.pickCount ? `, picked ${choice.pickCount}×` : ""}] ${p.nextStatement.text}`);
  if (p.ended) {
    console.log(`   ↺ chain ended: ${p.endReason}`);
    break;
  }
}

const state = await call("GET", `/api/sessions/${started.sessionId}`);
if (!state.ended) await call("POST", `/api/sessions/${started.sessionId}/end`, { reason: "quit" });
const final = await call("GET", `/api/sessions/${started.sessionId}`);
console.log(`\npicks: ${picked}; saved turns with a pick: ${final.summary.depth}; end reason: ${final.endReason}`);
if (final.summary.depth !== picked) {
  console.error("MISMATCH: not every step was saved");
  process.exit(1);
}
export {};
