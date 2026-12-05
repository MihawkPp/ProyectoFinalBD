import { z } from 'zod';
import { commonEnv, loadEnv, parseTrustProxy, type Dominio } from '@empresa/shared';

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = loadEnv(
    {
      ...commonEnv,
      PORT: z.coerce.number().int().default(8080),
      CORS_ORIGIN: z.string().default('http://localhost:5173'),
      RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(300),
      CATALOGO_URL: z.string().url().default('http://localhost:4001'),
      IDENTIDAD_URL: z.string().url().default('http://localhost:4002'),
      INVENTARIOS_URL: z.string().url().default('http://localhost:4003'),
      COMPRAS_URL: z.string().url().default('http://localhost:4004'),
      VENTAS_URL: z.string().url().default('http://localhost:4005'),
      REPORTES_URL: z.string().url().default('http://localhost:4006'),
      UPSTREAM_TIMEOUT_MS: z.coerce.number().int().default(5_000),
      REPORTES_TIMEOUT_MS: z.coerce.number().int().default(20_000),
      // Asistente de IA (fuera de DOMINIOS/MATRIZ): respuestas largas en streaming.
      ASISTENTE_URL: z.string().url().default('http://localhost:4007'),
      ASISTENTE_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(60_000),
      // Solo en Cloud Run: secreto compartido con Caddy (web) para aceptar únicamente su tráfico.
      EDGE_SECRET: z.string().min(24, 'mínimo 24 caracteres').optional(),
    },
    source,
  );
  const upstreams: Record<Dominio, string> = {
    catalogo: env.CATALOGO_URL,
    identidad: env.IDENTIDAD_URL,
    inventarios: env.INVENTARIOS_URL,
    compras: env.COMPRAS_URL,
    ventas: env.VENTAS_URL,
    reportes: env.REPORTES_URL,
  };
  return {
    ...env,
    upstreams,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    corsOrigins: env.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export type Config = ReturnType<typeof loadConfig>;
