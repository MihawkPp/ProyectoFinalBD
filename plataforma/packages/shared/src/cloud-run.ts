// Autenticación entre servicios privados de Cloud Run (IAM).
//
// En Cloud Run los seis servicios no son públicos: solo aceptan peticiones con un token de identidad
// de Google emitido para su URL. Con CLOUD_RUN_AUTH=true, cada llamada a otro servicio lleva ese token
// en `X-Serverless-Authorization` (Cloud Run lo valida igual que `Authorization`, que queda libre para
// el JWT del usuario). El token sale del servidor de metadatos con la cuenta de servicio del contenedor
// y se reutiliza hasta 5 minutos antes de vencer. Fuera de Cloud Run (local, CI, docker compose) no
// hace nada. El token nunca se registra en logs.

const METADATA =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity';
const MARGEN_MS = 5 * 60_000;

const cache = new Map<string, { token: string; vence: number }>();
const enCurso = new Map<string, Promise<string>>();

export const CABECERA_CLOUD_RUN = 'x-serverless-authorization';

export function cloudRunAuthActiva(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CLOUD_RUN_AUTH === 'true';
}

/** Cabeceras para llamar a `url` desde Cloud Run; `{}` si la autenticación IAM no está activa. */
export async function cabecerasCloudRun(url: string): Promise<Record<string, string>> {
  if (!cloudRunAuthActiva()) return {};
  const audiencia = new URL(url).origin;
  const c = cache.get(audiencia);
  if (c && c.vence - Date.now() > MARGEN_MS) return { [CABECERA_CLOUD_RUN]: `Bearer ${c.token}` };
  let p = enCurso.get(audiencia);
  if (!p) {
    p = pedirToken(audiencia).finally(() => enCurso.delete(audiencia));
    enCurso.set(audiencia, p);
  }
  return { [CABECERA_CLOUD_RUN]: `Bearer ${await p}` };
}

async function pedirToken(audiencia: string): Promise<string> {
  const res = await fetch(`${METADATA}?audience=${encodeURIComponent(audiencia)}`, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(3_000),
  });
  if (!res.ok) throw new Error(`El servidor de metadatos respondió ${res.status}`);
  const token = (await res.text()).trim();
  cache.set(audiencia, { token, vence: venceDe(token) });
  return token;
}

/** `exp` del JWT en milisegundos; si no se puede leer, se asume media hora. */
function venceDe(jwt: string): number {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
      exp?: number;
    };
    if (typeof payload.exp === 'number') return payload.exp * 1000;
  } catch {
    /* formato inesperado: se usa el valor por defecto */
  }
  return Date.now() + 30 * 60_000;
}

/** Solo para pruebas. */
export function limpiarCacheCloudRun(): void {
  cache.clear();
  enCurso.clear();
}
