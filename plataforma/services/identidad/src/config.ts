import { z } from 'zod';
import { commonEnv, loadEnv, pgUrl, parseTrustProxy } from '@empresa/shared';

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(4002),
      DATABASE_URL_IDENTIDAD: pgUrl,
      CATALOGO_URL: z.string().url().default('http://localhost:4001'),
      /** Orígenes admitidos en refresh/logout (protección CSRF del refresh token). */
      ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
      COOKIE_SECURE: z
        .enum(['true', 'false'])
        .default('true')
        .transform((v) => v === 'true'),
      LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).default(5),
    },
    source,
  );
  return {
    ...env,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    allowedOrigins: env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export type Config = ReturnType<typeof loadConfig>;
