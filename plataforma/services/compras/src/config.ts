import { z } from 'zod';
import { commonEnv, loadEnv, pgUrl, parseTrustProxy } from '@empresa/shared';

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(4004),
      DATABASE_URL_COMPRAS: pgUrl,
      CATALOGO_URL: z.string().url().default('http://localhost:4001'),
      IDENTIDAD_URL: z.string().url().default('http://localhost:4002'),
      INVENTARIOS_URL: z.string().url().default('http://localhost:4003'),
      /** Segundos que se reutiliza la instantánea de almacenes, productos y proveedores de catálogo. */
      CATALOGO_CACHE_SECONDS: z.coerce.number().int().min(0).default(60),
      /** Cada cuántos segundos se reintentan las recepciones pendientes de confirmar (0 = apagado). */
      OUTBOX_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(30),
    },
    source,
  );
  return { ...env, trustProxy: parseTrustProxy(env.TRUST_PROXY) };
}

export type Config = ReturnType<typeof loadConfig>;
