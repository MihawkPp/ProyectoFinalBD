#!/usr/bin/env bash
# Despliega en el servidor la última versión de la rama main.
#
# Lo ejecuta el CI por SSH (comando forzado en ~/.ssh/authorized_keys, ver docs/despliegue.md §7)
# o una persona a mano:  ~/ProyectoFinalBD/plataforma/deploy/desplegar.sh
#
# - Solo avanza en línea recta (--ff-only): si alguien editó archivos versionados en el servidor, se detiene.
# - plataforma/.env vive solo en el servidor; git no lo toca (está ignorado).
# - Reconstruye en el propio servidor y recrea solo los contenedores que cambiaron.
# - Termina con error si algún servicio no queda "healthy" en 3 minutos.
#
# Todo va dentro de main(): bash lee el script completo antes de ejecutarlo, así que el
# `git merge` que actualiza este mismo archivo no altera la ejecución en curso.
set -euo pipefail

main() {
  local repo="${REPO_DIR:-$HOME/ProyectoFinalBD}"
  cd "$repo"

  exec 9>/tmp/plataforma-desplegar.lock
  if ! flock -n 9; then
    echo "Ya hay un despliegue en curso." >&2
    exit 1
  fi

  echo "== Actualizando código (origin/main)"
  git fetch --quiet origin main
  git merge --ff-only origin/main
  git log -1 --format='   %h %s (%an, %cr)'

  cd plataforma
  if [ ! -f .env ]; then
    echo "Falta plataforma/.env en el servidor (ver docs/despliegue.md §5)." >&2
    exit 1
  fi

  echo "== Construyendo imágenes"
  docker compose build --quiet

  echo "== Recreando contenedores que cambiaron"
  docker compose up -d --remove-orphans

  echo "== Esperando que los servicios queden sanos"
  local intento estados pendientes
  for intento in $(seq 1 36); do
    # Health vacío = contenedor sin healthcheck (web/Caddy): basta con que esté corriendo.
    estados="$(docker compose ps -a --format '{{.Service}} {{.State}} {{.Health}}')"
    pendientes="$(echo "$estados" | awk '$2 != "running" || ($3 != "" && $3 != "healthy")')"
    if [ -z "$pendientes" ]; then
      echo "$estados" | sed 's/^/   /'
      docker image prune -f >/dev/null
      echo "== Despliegue completo"
      return 0
    fi
    sleep 5
  done

  echo "Servicios sin quedar sanos tras 3 minutos:" >&2
  echo "$pendientes" | sed 's/^/   /' >&2
  docker compose logs --tail=30 >&2 || true
  exit 1
}

main "$@"
