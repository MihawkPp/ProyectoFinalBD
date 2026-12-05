#!/usr/bin/env bash
# Prepara un proyecto de Google Cloud para que GitHub Actions despliegue la plataforma en Cloud Run.
# Se ejecuta en Cloud Shell (ya trae gcloud con tu sesión). Ver docs/despliegue.md.
#
#   bash plataforma/deploy/cloudrun/preparar.sh             # 1.ª vez: APIs, registro, cuentas, secretos, GitHub
#   bash plataforma/deploy/cloudrun/preparar.sh programador # tras el primer despliegue: reintentos de sagas
#
# Variables opcionales: PROYECTO (por defecto, el proyecto activo de gcloud), REGION (us-east4, junto a
# Neon en Virginia), REPO_GITHUB (MihawkPp/ProyectoFinalBD), REEMPLAZAR=1 (crea una versión nueva de
# los secretos que ya existen, p. ej. para cambiar una cadena de Neon).
#
# Es idempotente: puede repetirse sin romper nada. Nunca imprime secretos.
set -euo pipefail

PROYECTO="${PROYECTO:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-us-east4}"
REPO_GITHUB="${REPO_GITHUB:-MihawkPp/ProyectoFinalBD}"
REEMPLAZAR="${REEMPLAZAR:-0}"

SA_RUN="plataforma-run"
SA_DEPLOY="plataforma-deploy"
SERVICIOS_BD=(catalogo identidad inventarios compras ventas reportes)

paso() { printf '\n== %s\n' "$*"; }
falla() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[ -n "$PROYECTO" ] || falla "No hay proyecto activo. Ejecuta: gcloud config set project <id-del-proyecto>"
NUMERO="$(gcloud projects describe "$PROYECTO" --format='value(projectNumber)')" ||
  falla "No se encontró el proyecto $PROYECTO."
RUN_EMAIL="$SA_RUN@$PROYECTO.iam.gserviceaccount.com"
DEPLOY_EMAIL="$SA_DEPLOY@$PROYECTO.iam.gserviceaccount.com"
url() { printf 'https://%s-%s.%s.run.app' "$1" "$NUMERO" "$REGION"; }

existe_sa() { gcloud iam service-accounts describe "$1" --project "$PROYECTO" >/dev/null 2>&1; }
existe_secreto() { gcloud secrets describe "$1" --project "$PROYECTO" >/dev/null 2>&1; }

# Guarda un secreto (valor por stdin) y da acceso de lectura a la cuenta de los contenedores.
guardar_secreto() {
  local nombre="$1"
  if existe_secreto "$nombre"; then
    gcloud secrets versions add "$nombre" --project "$PROYECTO" --data-file=- >/dev/null
  else
    gcloud secrets create "$nombre" --project "$PROYECTO" --replication-policy=automatic --data-file=- >/dev/null
  fi
  gcloud secrets add-iam-policy-binding "$nombre" --project "$PROYECTO" \
    --member="serviceAccount:$RUN_EMAIL" --role=roles/secretmanager.secretAccessor --condition=None >/dev/null
}

preparar() {
  echo "Proyecto: $PROYECTO ($NUMERO) · Región: $REGION · Repositorio: $REPO_GITHUB"

  paso "Facturación"
  local fact
  fact="$(gcloud billing projects describe "$PROYECTO" --format='value(billingEnabled)' 2>/dev/null ||
    gcloud beta billing projects describe "$PROYECTO" --format='value(billingEnabled)' 2>/dev/null || true)"
  [ "$fact" = "True" ] || falla "El proyecto no tiene una cuenta de facturación vinculada (Facturación → Vincular)."
  echo "   vinculada"

  paso "Activando APIs (puede tardar un par de minutos)"
  gcloud services enable --project "$PROYECTO" \
    run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
    iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
    cloudresourcemanager.googleapis.com cloudscheduler.googleapis.com

  paso "Registro de imágenes (Artifact Registry)"
  if ! gcloud artifacts repositories describe plataforma --project "$PROYECTO" --location "$REGION" >/dev/null 2>&1; then
    gcloud artifacts repositories create plataforma --project "$PROYECTO" --location "$REGION" \
      --repository-format=docker --description="Imágenes de la plataforma"
  fi
  # Solo se guardan las 3 versiones más recientes de cada imagen (el nivel gratuito incluye 0,5 GB).
  local politica
  politica="$(mktemp)"
  cat >"$politica" <<'JSON'
[
  { "name": "conservar-recientes", "action": { "type": "Keep" }, "mostRecentVersions": { "keepCount": 3 } },
  { "name": "borrar-viejas", "action": { "type": "Delete" }, "condition": { "tagState": "any", "olderThan": "86400s" } }
]
JSON
  gcloud artifacts repositories set-cleanup-policies plataforma --project "$PROYECTO" --location "$REGION" \
    --policy="$politica" --no-dry-run >/dev/null
  rm -f "$politica"

  paso "Cuentas de servicio"
  existe_sa "$RUN_EMAIL" ||
    gcloud iam service-accounts create "$SA_RUN" --project "$PROYECTO" --display-name="Plataforma: contenedores"
  existe_sa "$DEPLOY_EMAIL" ||
    gcloud iam service-accounts create "$SA_DEPLOY" --project "$PROYECTO" --display-name="Plataforma: despliegue desde GitHub"
  # Los contenedores pueden invocarse entre sí (servicios privados con IAM).
  gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:$RUN_EMAIL" \
    --role=roles/run.invoker --condition=None >/dev/null
  # El CI despliega servicios, sube imágenes y los ejecuta con la cuenta de los contenedores.
  gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:$DEPLOY_EMAIL" \
    --role=roles/run.admin --condition=None >/dev/null
  gcloud artifacts repositories add-iam-policy-binding plataforma --project "$PROYECTO" --location "$REGION" \
    --member="serviceAccount:$DEPLOY_EMAIL" --role=roles/artifactregistry.writer >/dev/null
  gcloud iam service-accounts add-iam-policy-binding "$RUN_EMAIL" --project "$PROYECTO" \
    --member="serviceAccount:$DEPLOY_EMAIL" --role=roles/iam.serviceAccountUser >/dev/null
  # Solo metadatos (sin leer valores): el CI comprueba si existe el secreto opcional ANTHROPIC_API_KEY.
  gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:$DEPLOY_EMAIL" \
    --role=roles/secretmanager.viewer --condition=None >/dev/null
  echo "   $RUN_EMAIL"
  echo "   $DEPLOY_EMAIL"

  paso "Secretos (Secret Manager)"
  echo "   Las cadenas de Neon se escriben a ciegas (no se ven en pantalla ni quedan en el historial)."
  echo "   Usa la cadena POOLED de la rama produccion, con sslmode=require y sin channel_binding."
  local s nombre valor
  for s in "${SERVICIOS_BD[@]}"; do
    nombre="DATABASE_URL_${s^^}"
    if existe_secreto "$nombre" && [ "$REEMPLAZAR" != "1" ]; then
      echo "   $nombre: ya existe, se conserva"
      continue
    fi
    while true; do
      read -rsp "   $nombre (empresa-$s): " valor
      echo
      if [[ ! "$valor" =~ ^postgres(ql)?:// ]]; then
        echo "   Debe empezar por postgresql://"
      elif [[ ! "$valor" =~ sslmode=(require|verify-full) ]]; then
        echo "   Falta sslmode=require (sin eso el servicio no arranca en producción)"
      elif [[ "$valor" == *channel_binding* ]]; then
        echo "   Quita &channel_binding=require de la cadena"
      else
        break
      fi
    done
    printf '%s' "$valor" | guardar_secreto "$nombre"
    valor=""
    echo "   $nombre: guardado"
  done
  # Secretos aleatorios: se generan aquí y nadie necesita verlos.
  for nombre in JWT_SECRET INTERNAL_SERVICE_TOKEN EDGE_SECRET; do
    if existe_secreto "$nombre" && [ "$REEMPLAZAR" != "1" ]; then
      echo "   $nombre: ya existe, se conserva"
      continue
    fi
    openssl rand -base64 48 | tr -d '\n' | guardar_secreto "$nombre"
    echo "   $nombre: generado"
  done
  # Opcional: clave de Anthropic para el asistente de IA (sin ella, el chat queda desactivado).
  if existe_secreto ANTHROPIC_API_KEY && [ "$REEMPLAZAR" != "1" ]; then
    echo "   ANTHROPIC_API_KEY: ya existe, se conserva"
  else
    read -rsp "   ANTHROPIC_API_KEY (Enter para omitir; el asistente quedará desactivado): " valor
    echo
    if [ -n "$valor" ]; then
      printf '%s' "$valor" | guardar_secreto ANTHROPIC_API_KEY
      echo "   ANTHROPIC_API_KEY: guardado"
    else
      echo "   ANTHROPIC_API_KEY: omitido"
    fi
    valor=""
  fi

  paso "Conexión con GitHub (Workload Identity Federation, sin llaves)"
  if ! gcloud iam workload-identity-pools describe github --project "$PROYECTO" --location global >/dev/null 2>&1; then
    gcloud iam workload-identity-pools create github --project "$PROYECTO" --location global \
      --display-name="GitHub Actions"
  fi
  local condicion="assertion.repository == '$REPO_GITHUB' && assertion.ref == 'refs/heads/main'"
  if gcloud iam workload-identity-pools providers describe github --project "$PROYECTO" --location global \
    --workload-identity-pool github >/dev/null 2>&1; then
    gcloud iam workload-identity-pools providers update-oidc github --project "$PROYECTO" --location global \
      --workload-identity-pool github --attribute-condition="$condicion" >/dev/null
  else
    gcloud iam workload-identity-pools providers create-oidc github --project "$PROYECTO" --location global \
      --workload-identity-pool github --display-name="GitHub" \
      --issuer-uri="https://token.actions.githubusercontent.com" \
      --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
      --attribute-condition="$condicion"
  fi
  # Solo la rama main de este repositorio puede actuar como la cuenta de despliegue.
  gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_EMAIL" --project "$PROYECTO" \
    --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/projects/$NUMERO/locations/global/workloadIdentityPools/github/attribute.repository/$REPO_GITHUB" >/dev/null

  paso "Listo. Crea estas VARIABLES en GitHub (no son secretos)"
  echo "   Repositorio → Settings → Secrets and variables → Actions → pestaña Variables → New repository variable"
  echo
  printf '   %-20s %s\n' GCP_PROJECT_ID "$PROYECTO"
  printf '   %-20s %s\n' GCP_PROJECT_NUMBER "$NUMERO"
  printf '   %-20s %s\n' GCP_REGION "$REGION"
  printf '   %-20s %s\n' GCP_WIF_PROVIDER "projects/$NUMERO/locations/global/workloadIdentityPools/github/providers/github"
  printf '   %-20s %s\n' GCP_DEPLOY_SA "$DEPLOY_EMAIL"
  echo
  echo "   Después haz un push a main. La aplicación quedará en: $(url web)"
  echo "   Cuando el primer despliegue termine en verde, ejecuta: bash plataforma/deploy/cloudrun/preparar.sh programador"
}

# Cloud Scheduler llama cada 30 minutos al reintento de sagas de compras y ventas (en Cloud Run no hay
# CPU entre peticiones para el temporizador interno). El nivel gratuito incluye 3 tareas.
programador() {
  paso "Reintentos de sagas (Cloud Scheduler)"
  local token s destino
  local -a accion
  token="$(gcloud secrets versions access latest --secret=INTERNAL_SERVICE_TOKEN --project "$PROYECTO")"
  for s in compras ventas; do
    destino="$(url "$s")"
    # create usa --headers; update usa --update-headers.
    if gcloud scheduler jobs describe "outbox-$s" --project "$PROYECTO" --location "$REGION" >/dev/null 2>&1; then
      accion=(update http "outbox-$s" --update-headers="x-service-token=$token")
    else
      accion=(create http "outbox-$s" --headers="x-service-token=$token")
    fi
    gcloud scheduler jobs "${accion[@]}" --project "$PROYECTO" --location "$REGION" \
      --schedule="*/30 * * * *" --time-zone="America/Bogota" \
      --uri="$destino/internal/outbox/procesar" --http-method=POST \
      --oidc-service-account-email="$RUN_EMAIL" --oidc-token-audience="$destino" \
      --attempt-deadline=60s >/dev/null
    echo "   outbox-$s → $destino/internal/outbox/procesar (cada 30 min)"
  done
  token=""
}

case "${1:-preparar}" in
  preparar) preparar ;;
  programador) programador ;;
  *) falla "Uso: preparar.sh [preparar|programador]" ;;
esac
