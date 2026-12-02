import { z } from 'zod';
import { commonEnv, loadEnv, pgUrl, parseTrustProxy } from '@empresa/shared';

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(4003),
      DATABASE_URL_INVENTARIOS: pgUrl,
      CATALOGO_URL: z.string().url().default('http://localhost:4001'),
      /** Fecha de corte fija de los datos sembrados (vistas y reportes). */
      REPORT_CUTOFF_DATE: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .default('2026-10-31'),
      /** Segundos que se reutiliza la instantánea de almacenes y productos de catálogo. */
      CATALOGO_CACHE_SECONDS: z.coerce.number().int().min(0).default(60),
    },
    source,
  );
  return { ...env, trustProxy: parseTrustProxy(env.TRUST_PROXY) };
}

export type Config = ReturnType<typeof loadConfig>;
