#!/usr/bin/env bash
# Construye las 9 imágenes, las sube a Artifact Registry y las despliega en Cloud Run.
# Lo ejecuta el CI (trabajo "Desplegar en Cloud Run") ya autenticado con Workload Identity; el proyecto
# se prepara una vez con deploy/cloudrun/preparar.sh. Se ejecuta desde la carpeta plataforma/.
#
#   web (Caddy, pública) ──X-Edge-Secret──▶ gateway (pública, solo acepta a Caddy)
#        ──token IAM──▶ catalogo · identidad · inventarios · compras · ventas · reportes (privados)
#
# Los secretos (cadenas de Neon, JWT, token interno, secreto de borde) viven en Secret Manager y
# Cloud Run los inyecta como variables de entorno: nunca pasan por este script ni por los logs.
set -euo pipefail

: "${GCP_PROJECT_ID:?Falta GCP_PROJECT_ID}" "${GCP_PROJECT_NUMBER:?Falta GCP_PROJECT_NUMBER}" "${GCP_REGION:?Falta GCP_REGION}"
TAG="${GITHUB_SHA:-$(git rev-parse HEAD)}"
TAG="${TAG:0:12}"
REG="$GCP_REGION-docker.pkg.dev/$GCP_PROJECT_ID/plataforma"
RUN_SA="plataforma-run@$GCP_PROJECT_ID.iam.gserviceaccount.com"
url() { printf 'https://%s-%s.%s.run.app' "$1" "$GCP_PROJECT_NUMBER" "$GCP_REGION"; }
# Dominio propio opcional (variable PUBLIC_ORIGIN en GitHub); si no, la URL de Cloud Run de la web.
ORIGEN="${PUBLIC_ORIGIN:-$(url web)}"

declare -A APP=([catalogo]=services/catalogo [identidad]=services/identidad [inventarios]=services/inventarios
  [compras]=services/compras [ventas]=services/ventas [reportes]=services/reportes [asistente]=services/asistente
  [gateway]=gateway)
declare -A PUERTO=([catalogo]=4001 [identidad]=4002 [inventarios]=4003 [compras]=4004 [ventas]=4005
  [reportes]=4006 [asistente]=4007 [gateway]=8080 [web]=8080)
SERVICIOS=(catalogo identidad inventarios compras ventas reportes)

# Espera varios procesos en segundo plano y falla si alguno falló.
esperar() {
  local pid fallo=0
  for pid in "$@"; do wait "$pid" || fallo=1; done
  return "$fallo"
}

echo "== Imágenes ($TAG)"
gcloud auth configure-docker "$GCP_REGION-docker.pkg.dev" --quiet >/dev/null 2>&1
pids=()
for s in "${!APP[@]}"; do
  docker build --quiet --build-arg APP="${APP[$s]}" --build-arg PORT="${PUERTO[$s]}" -t "$REG/$s:$TAG" . >/dev/null &
  pids+=("$!")
done
docker build --quiet -f web/Dockerfile -t "$REG/web:$TAG" . >/dev/null &
pids+=("$!")
esperar "${pids[@]}"
pids=()
for s in "${!APP[@]}" web; do
  docker push --quiet "$REG/$s:$TAG" >/dev/null &
  pids+=("$!")
done
esperar "${pids[@]}"
echo "   9 imágenes en $REG"

URLS="CATALOGO_URL=$(url catalogo),IDENTIDAD_URL=$(url identidad),INVENTARIOS_URL=$(url inventarios)"
URLS+=",COMPRAS_URL=$(url compras),VENTAS_URL=$(url ventas),REPORTES_URL=$(url reportes)"
COMUNES="NODE_ENV=production,HOST=0.0.0.0,CLOUD_RUN_AUTH=true,TRUST_PROXY=true,APP_TIMEZONE=America/Bogota"
COMUNES+=",REPORT_CUTOFF_DATE=${REPORT_CUTOFF_DATE:-2026-10-31},OUTBOX_INTERVAL_SECONDS=0,$URLS"
SECRETOS="JWT_SECRET=JWT_SECRET:latest,INTERNAL_SERVICE_TOKEN=INTERNAL_SERVICE_TOKEN:latest"

# desplegar <servicio> <publico|privado> <máx. instancias> <variables> <secretos>
desplegar() {
  local acceso=--no-allow-unauthenticated
  [ "$2" = publico ] && acceso=--allow-unauthenticated
  gcloud run deploy "$1" --quiet \
    --project "$GCP_PROJECT_ID" --region "$GCP_REGION" \
    --image "$REG/$1:$TAG" --port "${PUERTO[$1]}" \
    --service-account "$RUN_SA" "$acceso" \
    --cpu 1 --memory 256Mi --cpu-boost --concurrency 80 --timeout 60 \
    --min-instances 0 --max-instances "$3" \
    --set-env-vars "$4" --set-secrets "$5" \
    --labels "app=plataforma,version=$TAG" >/dev/null
  echo "   $1 ($2) → $(url "$1")"
}

echo "== Servicios privados"
pids=()
for s in "${SERVICIOS[@]}"; do
  vars="$COMUNES"
  max=2
  if [ "$s" = identidad ]; then
    # Una sola instancia: el bloqueo por intentos fallidos de login vive en memoria.
    vars+=",ALLOWED_ORIGINS=$ORIGEN,COOKIE_SECURE=true"
    max=1
  fi
  desplegar "$s" privado "$max" "$vars" "$SECRETOS,DATABASE_URL_${s^^}=DATABASE_URL_${s^^}:latest" &
  pids+=("$!")
done
esperar "${pids[@]}"

echo "== Asistente de IA (privado)"
# Mínimo privilegio: sin INTERNAL_SERVICE_TOKEN ni cadenas de Neon; solo JWT_SECRET y, si existe en Secret Manager,
# ANTHROPIC_API_KEY (sin ella el servicio arranca y el chat responde 503). Llama a /v1 con el JWT del usuario.
ASISTENTE_VARS="NODE_ENV=production,HOST=0.0.0.0,CLOUD_RUN_AUTH=true,TRUST_PROXY=true"
ASISTENTE_VARS+=",CATALOGO_URL=$(url catalogo),INVENTARIOS_URL=$(url inventarios),COMPRAS_URL=$(url compras)"
ASISTENTE_VARS+=",VENTAS_URL=$(url ventas),ANTHROPIC_MODEL=${ANTHROPIC_MODEL:-claude-haiku-5-5}"
ASISTENTE_SECRETOS="JWT_SECRET=JWT_SECRET:latest"
if gcloud secrets describe ANTHROPIC_API_KEY --project "$GCP_PROJECT_ID" >/dev/null 2>&1; then
  ASISTENTE_SECRETOS+=",ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest"
else
  echo "   Aviso: falta el secreto ANTHROPIC_API_KEY; el asistente quedará desactivado (503)."
fi
# Una instancia: los límites de mensajes por usuario viven en memoria.
desplegar asistente privado 1 "$ASISTENTE_VARS" "$ASISTENTE_SECRETOS"

echo "== Gateway y web"
desplegar gateway publico 3 "$COMUNES,CORS_ORIGIN=$ORIGEN,ASISTENTE_URL=$(url asistente)" \
  "$SECRETOS,EDGE_SECRET=EDGE_SECRET:latest"
desplegar web publico 3 "SITE_ADDRESS=:8080,GATEWAY_UPSTREAM=$(url gateway)" "EDGE_SECRET=EDGE_SECRET:latest"

echo "== Comprobando $ORIGEN/api/estado"
# La primera vez arrancan contenedores y se despiertan las bases de Neon: se espera hasta ~3 minutos.
for intento in $(seq 1 18); do
  cuerpo="$(curl -fsS --max-time 30 "$ORIGEN/api/estado" 2>/dev/null || true)"
  if [ -n "$cuerpo" ] && echo "$cuerpo" | jq -e '.servicios | to_entries | all(.value == "lista")' >/dev/null 2>&1; then
    echo "$cuerpo" | jq -c .servicios
    echo "== Despliegue completo: $ORIGEN"
    exit 0
  fi
  sleep 10
done
echo "Los servicios no quedaron listos. Última respuesta: ${cuerpo:-<sin respuesta>}" >&2
echo "Revisa los registros en la consola de Cloud Run (cada servicio → Registros)." >&2
exit 1
