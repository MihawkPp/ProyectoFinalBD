# syntax=docker/dockerfile:1.7
# Imagen de un servicio Node del monorepo (services/* o gateway).
#   docker build --build-arg APP=services/catalogo --build-arg PORT=4001 -t plataforma/catalogo .
# - Compila con tsup (empaqueta @empresa/shared) y copia solo dependencias de producción (pnpm deploy).
# - Ejecuta como usuario sin privilegios (node), sin herramientas de compilación ni código fuente.
# - Sin secretos: toda la configuración entra por variables de entorno al ejecutar.

ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
ARG APP
RUN test -n "$APP" || (echo "Falta --build-arg APP=services/<servicio> | gateway" && false)
# CA_CERT (opcional): certificado de un proxy corporativo con inspección TLS, como secreto de build:
#   docker build --secret id=ca,src=/ruta/ca.crt ...   (no queda en ninguna capa de la imagen)
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY ${APP}/package.json ${APP}/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile --filter "./${APP}..."
COPY packages/shared packages/shared
COPY ${APP} ${APP}
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm --filter "./${APP}" build \
 && pnpm --filter "./${APP}" deploy --prod --legacy /out \
 && rm -rf /out/src /out/tests /out/node_modules/.cache

FROM ${NODE_IMAGE} AS runtime
ARG PORT=8080
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=${PORT} \
    NODE_OPTIONS=--max-old-space-size=96
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
# Consultas fijas del laboratorio SQL (solo las usa reportes; son ~40 KB).
COPY --chown=node:node db/consultas ./db/consultas
USER node
EXPOSE ${PORT}
# El puerto lo fija PORT (cada servicio tiene su valor por defecto); /health no toca la base.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
