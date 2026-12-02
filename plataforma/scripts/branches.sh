#!/usr/bin/env bash
# =====================================================================
# branches.sh — Ramas Neon dev/test para los 6 proyectos + repunte FDW
#
# Requisitos: neonctl (npm i -g neonctl), psql ≥ 14, jq, y NEON_API_KEY en el
# entorno (https://console.neon.tech → Account settings → API keys).
# Nunca imprime contraseñas ni cadenas de conexión: las escribe en
# .env.<rama> (permisos 600, ignorado por git).
#
# Uso:
#   scripts/branches.sh create            # crea dev y test (si no existen) en los 6 proyectos
#   scripts/branches.sh env dev           # escribe .env.dev con las cadenas pooled y _DIRECT
#   scripts/branches.sh repoint dev       # repunta el FDW de reportes@dev a las ramas dev
#   scripts/branches.sh reset-test        # restablece test desde main + env + repoint (antes de cada corrida de integración)
#   scripts/branches.sh status            # lista ramas y hosts (sin secretos)
#
# Las ramas heredan de main datos, roles y contraseñas (incluidos u_* y svc_*).
# La rama main NUNCA se modifica desde este script.
# =====================================================================
set -euo pipefail

PROYECTOS=(catalogo identidad inventarios compras ventas reportes)
OPERATIVOS=(catalogo identidad inventarios compras ventas)
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_ROLE="${NEON_DB_ROLE:-neondb_owner}"
DB_NAME="${NEON_DB_NAME:-neondb}"

die() { echo "error: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || die "falta '$1' en el PATH"; }
need neonctl; need jq; need psql
[[ -n "${NEON_API_KEY:-}" ]] || die "define NEON_API_KEY (no lo guardes en el repositorio)"
export NEON_API_KEY

NEON=(neonctl --api-key "$NEON_API_KEY" --output json)

project_id() {  # empresa-<servicio> → id
  local name="empresa-$1"
  "${NEON[@]}" projects list | jq -r --arg n "$name" '(.projects? // .) | .[] | select(.name==$n) | .id' | head -1
}

declare -A PID
load_ids() {
  for s in "${PROYECTOS[@]}"; do
    PID[$s]="$(project_id "$s")"
    [[ -n "${PID[$s]}" ]] || die "no encuentro el proyecto empresa-$s en esta cuenta"
  done
}

branch_exists() {  # proyecto rama
  "${NEON[@]}" branches list --project-id "${PID[$1]}" | jq -e --arg b "$2" '(.branches? // .) | any(.name==$b)' >/dev/null
}

conn() {  # proyecto rama [--pooled]
  neonctl --api-key "$NEON_API_KEY" connection-string "$2" --project-id "${PID[$1]}" \
    --role-name "$DB_ROLE" --database-name "$DB_NAME" ${3:-} | tr -d '\r\n'
}

host_of() { sed -E 's#^[a-z]+://[^@]+@([^/:?]+).*#\1#'; }

cmd_create() {
  load_ids
  for s in "${PROYECTOS[@]}"; do
    for b in dev test; do
      if branch_exists "$s" "$b"; then echo "· empresa-$s: rama $b ya existe"
      else
        "${NEON[@]}" branches create --project-id "${PID[$s]}" --name "$b" --parent main >/dev/null
        echo "✓ empresa-$s: rama $b creada desde main"
      fi
    done
  done
  echo "Siguiente: scripts/branches.sh env dev && scripts/branches.sh repoint dev (y lo mismo para test)"
}

cmd_env() {
  local rama="${1:?rama}"; [[ "$rama" != main ]] || die "no se generan cadenas de main con este script"
  load_ids
  local out="$ROOT/.env.$rama"
  umask 077
  {
    echo "# Generado por scripts/branches.sh env $rama — NO versionar (contiene contraseñas)"
    echo "NEON_BRANCH=$rama"
    for s in "${PROYECTOS[@]}"; do
      local up="${s^^}"
      echo "DATABASE_URL_${up}_OWNER=$(conn "$s" "$rama" --pooled)"
      echo "DATABASE_URL_${up}_DIRECT=$(conn "$s" "$rama")"
      echo "NEON_HOST_${up}_POOLED=$(conn "$s" "$rama" --pooled | host_of)"
    done
  } > "$out"
  chmod 600 "$out"
  echo "✓ escrito $out (600). El runtime usa DATABASE_URL_<SERVICIO> con el rol svc_*; ver .env.example."
}

cmd_repoint() {
  local rama="${1:?rama}"; [[ "$rama" != main ]] || die "el repunte nunca se aplica en main"
  local envf="$ROOT/.env.$rama"
  [[ -f "$envf" ]] || cmd_env "$rama"
  # shellcheck disable=SC1090
  set -a; source "$envf"; set +a
  local args=(-v "rama=$rama")
  for s in "${OPERATIVOS[@]}"; do
    local v="NEON_HOST_${s^^}_POOLED"; args+=(-v "host_$s=${!v}")
    local r="SVC_REPORTES_RO_PASSWORD_${s^^}"; [[ -n "${!r:-}" ]] && args+=(-v "ro_pwd_$s=${!r}")
  done
  psql "$DATABASE_URL_REPORTES_DIRECT" -X "${args[@]}" -f "$ROOT/db/09_fdw_repoint_template.sql"
  echo "✓ reportes@$rama lee ahora de las ramas $rama de los 5 proyectos operativos"
}

cmd_reset_test() {
  load_ids
  for s in "${PROYECTOS[@]}"; do
    branch_exists "$s" test || die "empresa-$s no tiene rama test (ejecuta: scripts/branches.sh create)"
    neonctl --api-key "$NEON_API_KEY" branches reset test --parent --project-id "${PID[$s]}" >/dev/null
    echo "✓ empresa-$s: test restablecida desde main"
  done
  # Tras el reset, reportes@test vuelve a apuntar a main: repuntar siempre.
  cmd_env test
  cmd_repoint test
}

cmd_status() {
  load_ids
  for s in "${PROYECTOS[@]}"; do
    echo "empresa-$s (${PID[$s]}):"
    "${NEON[@]}" branches list --project-id "${PID[$s]}" | jq -r '(.branches? // .) | .[] | "  - \(.name)\t\(.current_state // "")\t\(.updated_at // "")"'
  done
}

case "${1:-}" in
  create) cmd_create ;;
  env) cmd_env "${2:-}" ;;
  repoint) cmd_repoint "${2:-}" ;;
  reset-test) cmd_reset_test ;;
  status) cmd_status ;;
  *) sed -n '2,20p' "$0"; exit 1 ;;
esac
