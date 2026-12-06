# Production image: Next.js server + local embedding model.
# Build: docker build -t ulticause-graph .
# Run:   docker run -p 3000:3000 -e DATABASE_URL=postgres://... -e ANTHROPIC_API_KEY=... ulticause-graph

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Warm-up at build time would need a database; skip it here.
RUN SKIP_WARMUP=1 npm run build && npm prune --omit=dev
# Trim what the server never loads: the build cache, SWC for other libcs,
# onnxruntime binaries for other platforms, and the browser build of onnxruntime.
RUN rm -rf .next/cache node_modules/@next/swc-*-musl node_modules/onnxruntime-web/dist \
 && arch=$(node -p process.arch) \
 && find node_modules/onnxruntime-node/bin -mindepth 2 -maxdepth 2 ! -name linux -exec rm -rf {} + \
 && find node_modules/onnxruntime-node/bin -path '*/linux/*' -mindepth 3 -maxdepth 3 ! -name "$arch" -exec rm -rf {} +
ENV EMBEDDING_CACHE_DIR=/app/models
RUN node scripts/fetch-model.mjs

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    EMBEDDING_CACHE_DIR=/app/models \
    LOG_DIR=stdout
COPY --from=build --chown=node:node /app/package.json /app/next.config.mjs ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/lib/db/migrations ./lib/db/migrations
COPY --from=build --chown=node:node /app/models ./models
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/next", "start"]
