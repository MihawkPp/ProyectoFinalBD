// Configuración propia del asistente: NO extiende commonEnv (no necesita INTERNAL_SERVICE_TOKEN ni bases de datos).
// El asistente nunca tiene más privilegios que el usuario: solo llama a las rutas /v1 con el JWT de quien pregunta.
import { z } from 'zod';
import { loadEnv, parseTrustProxy } from '@empresa/shared';

/** Las variables vacías (`CLAVE=` en .env) cuentan como no definidas. */
const opcional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s);
const entero = (def: number, min: number, max: number) =>
  opcional(z.coerce.number().int().min(min).max(max).default(def));
const url = (def: string) => opcional(z.string().url().default(def));

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      NODE_ENV: opcional(z.enum(['development', 'test', 'production']).default('development')),
      HOST: opcional(z.string().default('0.0.0.0')),
      PORT: entero(4007, 1, 65535),
      JWT_SECRET: z.string().min(32, 'mínimo 32 caracteres'),
      TRUST_PROXY: opcional(z.string().default('loopback,uniquelocal')),
      LOG_LEVEL: opcional(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()),
      // Opcional: sin clave el servicio arranca (CI, e2e) y el chat responde 503.
      GOOGLE_API_KEY: opcional(z.string().min(1).optional()),
      // Flash-Lite: el modelo con más cuota en el nivel gratuito de Gemini.
      GOOGLE_MODEL: opcional(z.string().min(1).max(100).default('gemini-3.5-flash-lite')),
      CHAT_ENABLED: opcional(
        z
          .enum(['true', 'false'])
          .default('true')
          .transform((v) => v === 'true'),
      ),
      CHAT_MAX_MESSAGE_CHARS: entero(1000, 50, 4000),
      CHAT_MAX_ASSISTANT_CHARS: entero(4000, 200, 20000),
      CHAT_MAX_HISTORY: entero(10, 1, 40),
      CHAT_MAX_OUTPUT_TOKENS: entero(2048, 256, 16000),
      CHAT_RATE_LIMIT_PER_MIN: entero(10, 1, 1000),
      CHAT_DAILY_LIMIT: entero(100, 1, 100000),
      CHAT_TOOL_TIMEOUT_MS: entero(10000, 500, 60000),
      CATALOGO_URL: url('http://localhost:4001'),
      INVENTARIOS_URL: url('http://localhost:4003'),
      COMPRAS_URL: url('http://localhost:4004'),
      VENTAS_URL: url('http://localhost:4005'),
    },
    source,
  );
  return {
    ...env,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    upstreams: {
      catalogo: env.CATALOGO_URL,
      inventarios: env.INVENTARIOS_URL,
      compras: env.COMPRAS_URL,
      ventas: env.VENTAS_URL,
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;
export type Servicio = keyof Config['upstreams'];
