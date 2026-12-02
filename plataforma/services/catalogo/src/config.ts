import { z } from 'zod';
import { commonEnv, loadEnv, pgUrl, parseTrustProxy } from '@empresa/shared';

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(4001),
      DATABASE_URL_CATALOGO: pgUrl,
    },
    source,
  );
  return { ...env, trustProxy: parseTrustProxy(env.TRUST_PROXY) };
}

export type Config = ReturnType<typeof loadConfig>;
