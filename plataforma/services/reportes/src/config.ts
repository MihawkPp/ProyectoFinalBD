import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { commonEnv, loadEnv, pgUrl, parseTrustProxy } from '@empresa/shared';

/** db/consultas puede estar junto al proceso (imagen Docker) o en la raíz del monorepo (desarrollo). */
function consultasPorDefecto(): string {
  const candidatos = [resolve(process.cwd(), 'db/consultas'), resolve(process.cwd(), '../../db/consultas')];
  return candidatos.find((c) => existsSync(resolve(c, 'manifest.json'))) ?? candidatos[0]!;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(4006),
      DATABASE_URL_REPORTES: pgUrl,
      /** Fecha de corte de los datos de demostración (las consultas de db/07 la usan como "hoy"). */
      REPORT_CUTOFF_DATE: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .default('2026-10-31'),
      CONSULTAS_DIR: z.string().optional(),
      /** Tiempo máximo de cada consulta de reportes (las vistas cruzan cinco bases por FDW). */
      REPORT_STATEMENT_TIMEOUT: z
        .string()
        .regex(/^\d+(ms|s)$/)
        .default('15s'),
    },
    source,
  );
  return {
    ...env,
    consultasDir: env.CONSULTAS_DIR ?? consultasPorDefecto(),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  };
}

export type Config = ReturnType<typeof loadConfig>;
