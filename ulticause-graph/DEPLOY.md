# Deploying Ulticause Graph

The app ships as one Docker image (`Dockerfile`) plus a Postgres database with the pgvector extension. Any host that runs a container and gives you Postgres works.

## Railway (the chosen host)

`railway.json` tells Railway to build the `Dockerfile` and to use `/api/health` as the health check. The app lives in `ulticause-graph/` inside the repository, so the service's root directory must point there.

1. **Push this repository to GitHub.** Railway deploys from there and redeploys on every push to `main`.
2. **Create a project** at railway.com: *New Project → Deploy from GitHub repo →* pick the repository.
3. **Set the root directory:** open the new service, then *Settings → Source → Root Directory* = `/ulticause-graph`. Railway then finds `railway.json` and the `Dockerfile`.
4. **Add the database:** in the project, *New → Template →* search **pgvector**, and deploy the Postgres + pgvector template. A plain Railway Postgres may lack the extension; if the app's logs say `extension "vector" is not available`, use the pgvector template instead.
5. **Set the app's variables** (service → *Variables*):
   - `DATABASE_URL` = `${{pgvector.DATABASE_URL}}`. Use the database service's real name if it differs. This is the private network address, so no SSL is needed.
   - `ANTHROPIC_API_KEY` = the key that pays for free turns. Create a separate key for production in the Claude Console so you can revoke it on its own.
   - `USAGE_SALT` = output of `openssl rand -hex 32`
   - Optional: `FREE_AI_TURNS_SITE` (your daily ceiling), `FREE_AI_TURNS_PER_PLAYER`, `RATE_LIMIT_PER_MINUTE`
6. **Deploy, then open a public URL:** service → *Settings → Networking → Generate Domain*. Railway sets `PORT` and terminates HTTPS in front of the app.
7. **Load your graph:** copy the database's public URL (`DATABASE_PUBLIC_URL` on the database service), then from your machine:

   ```bash
   cd ulticause-graph
   npm run db:copy -- postgres://ulticause:ulticause@localhost:5432/ulticause "<DATABASE_PUBLIC_URL>"
   ```

8. **Check:** `https://<your-domain>/api/health` should return `{"ok":true}`, and `/api/status` shows `"llmProvider":"anthropic"`.

Logs: service → *Deployments → View logs*. LLM calls and dedup decisions show up there as JSON lines.

## What the server needs

- **A container host** with at least **1 GB RAM**. The local embedding model (MiniLM) and the Next.js server share it. Serverless platforms like Vercel are a poor fit: the native embedding runtime is large and would reload on cold starts.
- **Postgres 15+ with pgvector.** Neon, Supabase, Render Postgres and Railway all offer it. Migrations run automatically when the server starts, including `CREATE EXTENSION vector`. If your provider does not let the app user create extensions, enable `vector` in its dashboard first.
- **HTTPS in front of the app.** Every host above provides it. The app trusts the first `X-Forwarded-For` hop for each client's IP address.

## Environment variables

| Variable | Required | Value |
|---|---|---|
| `DATABASE_URL` | yes | `postgres://user:pass@host:5432/db`. Add `?sslmode=require` if your provider needs SSL. |
| `ANTHROPIC_API_KEY` | for free play | The key that pays for free turns. Leave it unset and set `FREE_AI_TURNS_PER_PLAYER=0` for own-key-only play. |
| `USAGE_SALT` | yes | A long random string (`openssl rand -hex 32`). Keeps hashed IPs unguessable. |
| `FREE_AI_TURNS_PER_PLAYER` | no | Default 30 per player (and per IP) per day |
| `FREE_AI_TURNS_SITE` | no | Default 1000 per day for the whole site: your daily spending ceiling |
| `RATE_LIMIT_PER_MINUTE` | no | Default 30 requests per minute per IP to the play routes |
| `LLM_MODEL`, `LLM_MODEL_SPLIT_CLAIMS`, `LLM_MODEL_SAME_CLAIM` | no | Model choices; see the README |
| `TRUST_PROXY` | no | Set to `0` only if nothing sits in front of the app (clients could forge `X-Forwarded-For`) |

The image already sets `NODE_ENV=production`, `PORT=3000`, `LOG_DIR=stdout` (JSON log lines go to the host's log viewer) and `EMBEDDING_CACHE_DIR=/app/models` (the model is baked into the image).

## Load the graph

The production database starts empty. From your machine, copy your local graph into it. The target must be empty; the source is only read.

```bash
npm run db:copy -- postgres://ulticause:ulticause@localhost:5432/ulticause "$PROD_DATABASE_URL"
```

Or start fresh from the five seed chains:

```bash
DATABASE_URL="$PROD_DATABASE_URL" npm run seed
```

## Check it

- `GET /api/health` returns `{"ok":true}` when the server and database are up. Point the host's health check at it.
- `GET /api/status` shows the active model provider and graph size.
- Spending so far today:

```sql
select key_source, turns, calls, input_tokens, output_tokens from llm_usage where day = current_date and subject = 'site';
```

## Try the image locally

```bash
docker compose --profile app up --build
```

This serves the production image at http://localhost:3001 against the local database. It runs on the offline mock unless `ANTHROPIC_API_KEY` is set in your shell.

## Limits to know

- The per-minute rate limit lives in each server's memory. Run one instance, or put a shared limiter in front if you scale out. The daily caps live in the database and hold across instances.
- The image is about 1.7 GB. Most of that is the embedding runtime and Next.js, so the first deploy uploads slowly; later deploys reuse cached layers.
