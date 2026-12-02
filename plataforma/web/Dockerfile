# syntax=docker/dockerfile:1.7
# Web (React + Vite) compilada y servida por Caddy, que además hace de proxy /api → gateway.
#   docker build -f web/Dockerfile -t plataforma/web .
# Nunca se compila con VITE_DEMO_MODE=true para un despliegue público.

ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY web/package.json web/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile --filter "./web..."
COPY packages/shared packages/shared
COPY web web
ARG VITE_REPORT_CUTOFF_DATE=2026-10-31
ENV VITE_API_BASE_URL=/api \
    VITE_DEMO_MODE=false \
    VITE_REPORT_CUTOFF_DATE=${VITE_REPORT_CUTOFF_DATE}
RUN pnpm --filter "./web" build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/web/dist /srv
