#!/usr/bin/env bash
# Arranca la plataforma compilada (servicios + gateway + `vite preview`) para Playwright, en CI o en local.
# Requiere `pnpm build` previo y las DATABASE_URL_* de una réplica (nunca Neon produccion).
# Uso: scripts/e2e-stack.sh start | stop
set -euo pipefail
cd "$(dirname "$0")/.."
PIDS=.e2e-pids

case "${1:-start}" in
  start)
    : > "$PIDS"
    # `exec` hace que el PID guardado sea el del propio proceso (así `stop` lo detiene).
    # El asistente arranca sin ANTHROPIC_API_KEY (el chat responde 503); no usa base de datos.
    for s in catalogo identidad inventarios compras ventas reportes asistente; do
      (cd "services/$s" && exec node dist/index.js > "/tmp/e2e-$s.log" 2>&1) &
      echo $! >> "$PIDS"
    done
    (cd gateway && exec node dist/index.js > /tmp/e2e-gateway.log 2>&1) &
    echo $! >> "$PIDS"
    (cd web && exec node node_modules/vite/bin/vite.js preview --strictPort > /tmp/e2e-web.log 2>&1) &
    echo $! >> "$PIDS"
    for i in $(seq 1 60); do
      if curl -fsS http://localhost:4173/api/estado 2>/dev/null | grep -q '"reportes":"lista"'; then
        echo "plataforma lista"; exit 0
      fi
      sleep 1
    done
    echo "la plataforma no arrancó; últimos logs:" >&2
    tail -n 5 /tmp/e2e-*.log >&2
    exit 1
    ;;
  stop)
    [ -f "$PIDS" ] && xargs -r kill < "$PIDS" 2>/dev/null || true
    rm -f "$PIDS"
    ;;
esac
