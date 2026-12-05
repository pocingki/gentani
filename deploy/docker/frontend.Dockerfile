# syntax=docker/dockerfile:1.7
# Frontend Next.js (output standalone). Variabel NEXT_PUBLIC_* DITANAM saat build → satu image per lingkungan.
#   docker build -f deploy/docker/frontend.Dockerfile --build-arg NEXT_PUBLIC_IPIT_API_URL=https://<api> --build-arg NEXT_PUBLIC_SITE_URL=https://<app> -t ipit-frontend:<tag> .
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ARG NEXT_PUBLIC_IPIT_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MAP_STYLE_URL=
ARG NEXT_PUBLIC_MAP_SATELLITE_STYLE_URL=
ARG NEXT_PUBLIC_REGION_API_URL=
RUN test -n "$NEXT_PUBLIC_IPIT_API_URL" || (echo "NEXT_PUBLIC_IPIT_API_URL wajib (tanpa itu UI berjalan dalam mode DEMO)" >&2; exit 1)
ENV NEXT_PUBLIC_IPIT_API_URL=${NEXT_PUBLIC_IPIT_API_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_MAP_STYLE_URL=${NEXT_PUBLIC_MAP_STYLE_URL} \
    NEXT_PUBLIC_MAP_SATELLITE_STYLE_URL=${NEXT_PUBLIC_MAP_SATELLITE_STYLE_URL} \
    NEXT_PUBLIC_REGION_API_URL=${NEXT_PUBLIC_REGION_API_URL} \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY next.config.ts tsconfig.json postcss.config.mjs eslint.config.mjs ./
COPY src ./src
COPY public ./public
# prebuild: menyalin worker MapLibre ke public/vendor (scripts/copy-map-worker.mjs)
COPY scripts/copy-map-worker.mjs ./scripts/copy-map-worker.mjs
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
ARG IPIT_RELEASE=unknown
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1 IPIT_RELEASE=${IPIT_RELEASE}
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=root:root /app/.next/standalone ./
COPY --from=build --chown=root:root /app/.next/static ./.next/static
COPY --from=build --chown=root:root /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/ipit/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
