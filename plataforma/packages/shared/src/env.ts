// Carga y valida variables de entorno con Zod. Los mensajes nunca incluyen el valor (puede ser secreto).
import { z } from 'zod';

export function loadEnv<S extends z.ZodRawShape>(
  shape: S,
  source: NodeJS.ProcessEnv = process.env,
): z.infer<z.ZodObject<S>> {
  const parsed = z.object(shape).safeParse(source);
  if (!parsed.success) {
    const vars = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida → ${vars}`);
  }
  return parsed.data;
}

export const commonEnv = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  JWT_SECRET: z.string().min(32, 'mínimo 32 caracteres'),
  INTERNAL_SERVICE_TOKEN: z.string().min(24, 'mínimo 24 caracteres'),
  TRUST_PROXY: z.string().default('loopback,uniquelocal'),
};

/** Valida que una cadena sea postgres:// y exige sslmode en producción. */
export const pgUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\//, 'debe ser una cadena postgresql://')
  .refine(
    (v) => process.env.NODE_ENV !== 'production' || /sslmode=(require|verify-full)/.test(v),
    'en producción requiere sslmode=require',
  );

export function parseTrustProxy(v: string): boolean | string | number {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}
