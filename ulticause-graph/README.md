# Ulticause Graph

Players ask "Why?" about a statement, pick the explanation they like best, and keep going until no deeper reason is known (an **ulticause**). Every pick is saved into one shared, directed graph of explanations. Built from `../ProjectPlan.pdf`; the plan's glossary terms are used the same way in code.

## Start it

From the folder above this one:

```bash
./start.sh              # Docker Postgres + Claude, http://localhost:3000
./start.sh --mock 3001  # offline mock, another port
./start.sh --pglite     # in-process PGlite instead of Docker
```

It starts the Postgres container, installs dependencies if needed, migrates and seeds once, then runs the dev server.

To deploy, see [DEPLOY.md](DEPLOY.md).

## Quick start (no server, no API key)

```bash
npm install
npm run seed      # migrates and loads the five seed chains from the original game
npm run dev       # http://localhost:3000
```

With no `DATABASE_URL`, the app uses **PGlite** (Postgres + pgvector, in process) stored in `./.data/pglite`. Stop the dev server before running scripts against that folder, because only one process can open it at a time. With no LLM credentials, the app runs on a **deterministic mock**: it labels its explanations "Placeholder …" and the UI shows an "Offline mode" badge. Embeddings always run locally (`Xenova/all-MiniLM-L6-v2`, downloaded on first use).

### With Postgres and Claude

```bash
docker compose up -d --wait
cp .env.example .env    # set DATABASE_URL and LLM_API_KEY (or ANTHROPIC_API_KEY / `ant auth login`)
npm run seed
npm run dev
```

Verified on `pgvector/pgvector:pg17` (pgvector 0.8): migrations, HNSW search and the full test suite (`npm run test:pg`, which recreates a scratch `ulticause_test` database in the container).

To move a PGlite graph into Postgres (the target must be empty; the source is only read):

```bash
npm run db:copy -- pglite:./.data/pglite postgres://ulticause:ulticause@localhost:5432/ulticause
```

## Scripts

| Command | Does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js app |
| `npm run seed [-- --force]` | Loads the seed chains through the split → normalize → search → decide pipeline |
| `npm run db:migrate` | Applies migrations (they also run automatically on first DB use) |
| `npm run db:generate` | Generates a new migration after editing `lib/db/schema.ts` |
| `npm test` | Vitest: dedup traps, normalize/split, play loop, seed summaries, loops, merge, fingerprints |
| `npm run test:pg` | The same suite against the Docker Postgres (scratch `ulticause_test` database) |
| `npm run db:copy -- <from> <to>` | Copies every row between databases (e.g. PGlite → Postgres); target must be empty |
| `npm run eval [-- --no-guard]` | Precision/recall of "same claim" per threshold setting on `eval/pairs.json` plus labeled pairs in `eval/harvested.json` (`--hand-written` leaves those out) |
| `npm run harvest [-- --min 0.75]` | Adds borderline dedup decisions from `logs/dedup.jsonl` to `eval/harvested.json` with `"same": null`, for you to label |
| `npm run simulate -- --start "…" --strategy first\|ai-random [--max 20]` | Plays chains automatically to measure chain length (point `DATABASE_URL` at a scratch DB) |
| `npm run play:test -- --steps 10 [--start "…"] [--prefer graph\|ai]` | Plays a chain over HTTP against a running server |
| `npm run merge -- <duplicateId> <survivorId>` | Admin merge (never deletes; logged to `logs/merge.jsonl`) |

## Layout

```
app/                pages: / (intro), play, explore, statement/[id], player/[id]
app/api/            route handlers (below)
lib/db/             schema (Drizzle), migrations, client (Postgres or PGlite)
lib/llm/            llm.generate(promptName, input, schema); providers: anthropic, mock
lib/llm/prompts/    one file per prompt, its output schema beside it
lib/dedup/          split, normalize, search, decide, trap guard, embeddings
lib/graph/          edges + cycle check, ulticause logic, path queries, merge, flags
lib/play.ts         sessions, candidates, pick, end, chain summary
lib/fingerprint.ts  per-player fingerprint
seed/chains.ts      the five seed chains (raw wording + expected splits)
eval/               105 labeled same/different pairs and the scorer
```

## API

| Method and path | Does |
|---|---|
| `POST /api/sessions` | Start from `{statementId}`, `{text}` or `{random: true}`; optional `userId`, `handle` |
| `GET /api/sessions/:id` | Current statement and chain so far |
| `POST /api/sessions/:id/candidates` | Existing explanations + AI candidates, deduplicated; asking again before a pick returns the same cards |
| `POST /api/sessions/:id/pick` | `{index}`: saves the pick (and unpicked proposals) and returns the next statement |
| `POST /api/sessions/:id/end` | `{reason: "ulticause" \| "quit" \| "loop"}`, returns the summary |
| `GET /api/statements/:id` | Statement with causes, effects and aliases |
| `GET /api/statements/search?q=` | Text and similarity search |
| `GET /api/graph?root=&depth=&proposals=0\|1` | Subgraph for the graph view |
| `POST /api/edges/:id/flag` | `{userId?, reason?}` |
| `GET /api/users/:id/fingerprint` | Branch share, ulticauses reached, average depth, … |
| `GET /api/status` | Active providers and graph size |
| `GET /api/ai?userId=` | Where fresh explanations come from for this player (`owner`, `player`, `mock`, `off`) and free turns left today |

Routes that call the model accept the player's own key in the `x-anthropic-key` header.

## Milestone status

| # | Done when | Status |
|---|---|---|
| 1 | `GET /api/statements/:id` returns a seeded statement with causes and effects | ✅ (test + manual) |
| 2 | A 10-step chain can be played by script, every step saved in turns | ✅ `npm run play:test` |
| 3 | Evaluation set ≥ 95% precision on "same" | ✅ with Claude Opus 5.5 as judge: 100.0% precision, 94.3% recall at 0.95/0.85 (offline mock: 100.0% / 65.7%). See "Eval results" |
| 4 | A new player can finish a chain without help | ✅ checked with a headless browser at desktop and phone widths |
| 5 | Playing a seed chain to its end gives the right summary | ✅ tests for chains 3 and 4 |
| 6 | Two players with different habits get different fingerprints | ✅ test |

## Decisions on the plan's open questions (v1 defaults, easy to change)

- **Typed explanations:** no. Players only pick candidates (the plan's abuse mitigation). They may type a *starting* statement, which goes through dedup.
- **Pick counts before choosing:** shown, as in the plan's play-loop diagram ("already in the graph, picked N times"). This may bias choices; revisit with data.
- **Who confirms an ulticause:** the model (`no_deeper_explanation` with a kind), or the player's "No deeper reason" button (kind `unknown`, never downgrading a known kind). A statement is unmarked as soon as someone picks an explanation for it.
- **Accounts:** anonymous players; the id lives in the browser's localStorage.
- **Models:** Claude Opus 5.5 (`claude-opus-5-5`) for all three prompts; local MiniLM embeddings (384-d), so search needs no API key.

## Steering chains toward roots

Without steering, Claude always knows a deeper detail, so a chain can run 20+ whys into ever more technical physics. Four things keep chains near the original game's 7–14:

- **Prompt:** the AI knows the target depth (`CHAIN_TARGET_DEPTH`, default 8). It is asked for short, single-clause candidates that jump to the most fundamental direct cause. Near or past the target, it must offer a root principle or say there is no deeper explanation.
- **Convergence:** the AI sees the graph's known roots and similar statements that already lead to one, so it can link into an existing route word for word.
- **Cards:** each card shows "⊥ N steps to a root" (from picked routes in the graph) or "⊥ root principle", and cards are sorted closest-to-root first.
- **Roots end the chain:** reaching a statement marked as an ulticause, or picking a card the AI called a root, ends the chain without another model call.

Measured with Claude from "People get tired at night." (2026-12-06): 21 whys before these changes; 8 for a player picking random fresh AI cards; 6 for a player taking the top card.

## Departures from the plan, and why

- **Temperature 0:** Claude Opus 5.5 rejects sampling parameters, so the split and same-claim prompts run at `effort: "low"` instead. Requests opt in to server-side refusal fallbacks (`fallbacks: "default"`).
- **Trap guard:** local embeddings rate "All swans are white" and "Most swans are white" at 0.955, above the 0.95 auto-merge threshold. A deterministic guard (`lib/dedup/traps.ts`) checks every candidate match for the quantifier, negation, direction and frame traps. A flagged pair is never merged on similarity alone. By default (`DEDUP_GUARD_MODE=route`) the same-claim check decides it. With `DEDUP_GUARD_MODE=block` it is treated as a different claim without asking. The trap pairs in the eval were written alongside the guard, so grow the eval set with real data.
- **Logging:** prompts, responses and dedup decisions go to `logs/*.jsonl` (tagged with session id) rather than a new table, to avoid changing the data model.
- **Compound picks:** a split candidate's claim nearest the effect is linked to the current statement, and the next "Why?" asks about the deepest claim. `turns.offered` also records the resolved statement id and `chosen`/`nextStatementId` on the picked candidate.
- **Seed details:** a few seed items had dangling pronouns ("Ancestors who did…", "…require this"), so their expected splits spell out the referent. Chain 4's "Their disobedience…" also carries the Abrahamic frame. Chain 5 is left unfinished, as in the plan.
- **`llm_usage` table:** added with the owner's approval for the free-play caps. It is separate from the plan's tables and changes none of them.
- **Unpicked proposals (`PROPOSALS=gate`, default):** the plan saves every unpicked card as a low-weight proposal edge. That turned each AI card nobody picked into a dead-end statement (about 60 from one 21-step chain). Now an unpicked card becomes a proposal edge only when it matched a statement already in the graph; new AI text stays in `turns.offered` (so the summary's branches not taken still show it) until a player picks it. `PROPOSALS=keep` restores the plan's rule. Nothing is deleted; statements created before this change stay, but "Random statement" no longer starts from AI text nobody picked.

## Who pays: free turns and player keys

The server's key pays for a capped amount of free play each day (UTC). Past the cap, the game keeps working from the graph, and players can add their own Anthropic key for fresh explanations.

- **A free turn** is one fresh set of AI explanations. Graph cards and cached AI cards cost nothing and are never capped. Each player gets `FREE_AI_TURNS_PER_PLAYER` (default 30) a day, each IP address the same (so clearing the browser does not reset it), and the whole site `FREE_AI_TURNS_SITE` (default 1000). Split and same-claim calls are capped at `FREE_AI_CALLS_PER_TURN` (10) times the turn cap, so typed starting statements cannot be used to run up the bill.
- **Past the cap**, fresh explanations stop: the cards come from the graph only, and split and same-claim fall back to the offline heuristics. If nobody has explained the statement yet, the player is asked to add a key, choose "No deeper reason", or stop. Nothing is saved for that empty turn, so "Try again" works once a key is added.
- **A player's own key** ("Use my own Anthropic key" on the play page) is kept in their browser (sessionStorage, or localStorage if they tick "remember") and sent in the `x-anthropic-key` header with their requests. The server uses it for that request only and never stores or logs it. Their calls are not capped and are billed to their account. A rejected key, an empty credit balance or a rate limit is reported to them plainly.
- **BYOK only:** set `FREE_AI_TURNS_PER_PLAYER=0`; a deployment then needs no Anthropic key of its own.
- **Usage** is recorded in `llm_usage` (calls, turns, tokens per day for the site, each player and each IP), split by whose key paid. IP addresses are stored only as salted hashes; set `USAGE_SALT` in production. The client IP is read from `X-Forwarded-For`, so deploy behind a proxy that sets it.

```sql
select subject, key_source, turns, calls, input_tokens, output_tokens from llm_usage where day = current_date and subject = 'site';
```

## Cost and latency

Each "Why?" used to make about six Claude calls: one to generate candidates, one split per candidate, and same-claim checks. Now:

- **Candidates are cached per statement** (`CANDIDATE_CACHE_HOURS`, default 168; 0 turns it off). A later session asking about the same statement reuses the AI cards from the latest earlier turn on it, with graph matches refreshed (merges followed, exact matches picked up), so it costs no model call. Existing edges are always shown first. If every cached card has since become a graph card, the model is asked again.
- **Plainly single claims skip the split call** (`SPLIT_SKIP_ATOMIC`, on by default): one sentence with no connective ("because", "so", "and", "which", ";" …) and no pronoun to resolve ("it", "this", "they" …). The generate prompt already asks for single-clause candidates, so most skip it.
- **Repeated deterministic calls** (split, same-claim) are answered from an in-process memo (`LLM_MEMO_SIZE`, default 5000; 0 turns it off).
- **Candidates are split and matched in parallel**, so the wait is about one round of calls rather than one per card.
- **Per-prompt models:** `LLM_MODEL_SPLIT_CLAIMS`, `LLM_MODEL_SAME_CLAIM` and `LLM_MODEL_GENERATE_EXPLANATIONS` override `LLM_MODEL` for one prompt, e.g. a smaller model for the frequent split and same-claim calls. All default to Claude Opus 5.5. Rerun `npm run eval` before trusting a smaller model for same-claim; `logs/llm.jsonl` records the model used for each call.

## Eval results (2026-12-06, Claude Opus 5.5, MiniLM embeddings, 105 pairs)

| Setup | Precision | Recall |
|---|---|---|
| Offline mock (either guard mode) | 100% | 66% |
| Guard blocks flagged pairs, Claude judges 0.85–0.95 | 100% | 77% |
| **Guard routes flagged pairs to Claude (default)** | **100%** | **94%** |
| No guard, auto-merge ≥ 0.95 | 59% | 94% |
| No guard, Claude judges every pair ≥ 0.85 | 100% | 91% |

Without the guard, every wrong merge had cosine ≥ 0.95, so the threshold merged it before Claude was asked. When Claude judged those pairs itself, it rejected every quantifier, negation, direction and frame trap. In route mode it also accepted the reordered paraphrases that blocking had rejected ("The Moon causes ocean tides" / "Ocean tides are caused by the Moon"). Re-run with `npm run eval` (add `--block` or `--no-guard` to compare).
