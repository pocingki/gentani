# syntax=docker/dockerfile:1.7
# Backend IPIT (Node 24 + node:sqlite + tsx). Konteks build = root repository:
#   docker build -f deploy/docker/backend.Dockerfile -t ipit-backend:<tag> .
# Sematkan image dasar dengan digest untuk build yang dapat diulang:  --build-arg NODE_IMAGE=node:24-bookworm-slim@sha256:<digest>
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
# tsx (runtime TypeScript) adalah devDependency → install lengkap; sharp memakai biner prebuilt linux dari lockfile.
# OCR KTP: tesseract.js (WASM) + data bahasa Indonesia (@tesseract.js-data/ind) dari lockfile — dibaca lokal, tanpa unduhan saat berjalan.
RUN npm ci --no-audit --no-fund && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime
ARG IPIT_RELEASE=unknown
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    LOG_FORMAT=json \
    LOG_ACCESS=true \
    SHUTDOWN_DRAIN_MS=3000 \
    SHUTDOWN_TIMEOUT_MS=15000 \
    IPIT_RELEASE=${IPIT_RELEASE}
# tini = PID 1 yang meneruskan SIGTERM ke node (graceful shutdown) dan memanen proses zombie.
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps --chown=root:root /app/node_modules ./node_modules
COPY --chown=root:root backend/package.json backend/tsconfig.json backend/openapi.yaml ./
COPY --chown=root:root backend/src ./src
# kode bersama dengan frontend (alias tsconfig "@/*" → ../src/*, yaitu /src di image)
COPY --chown=root:root src/config /src/config
COPY --chown=root:root src/features /src/features
COPY --chown=root:root src/lib /src/lib
COPY --chown=root:root backend/migrations ./migrations
COPY --chown=root:root backend/scripts/env-drill.ts backend/scripts/prod-mode-verify.ts ./scripts/
# Kode milik root & hanya-baca bagi proses; proses berjalan sebagai user non-root "node" (uid 1000).
# Data HANYA di volume yang di-mount (DATABASE_PATH, DATA_DIR, backup, jangkar, berkas emergency stop).
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/ipit/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "tsx", "src/server.ts"]
