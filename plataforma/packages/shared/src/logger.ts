// Logger pino con redacción de secretos: nunca se imprimen tokens, contraseñas ni cadenas de conexión.
import type { LoggerOptions } from 'pino';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-service-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.contrasena',
  '*.password_hash',
  '*.passwordHash',
  '*.connectionString',
  '*.token',
  '*.refreshToken',
];

const CONN_RE = /postgres(ql)?:\/\/[^\s'"]+/gi;

/** Elimina cadenas de conexión de un texto libre (mensajes de error). */
export function scrubSecrets(text: string): string {
  return text.replace(CONN_RE, 'postgresql://***');
}

export function loggerOptions(service: string): LoggerOptions {
  const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info');
  return {
    level,
    base: { service },
    redact: { paths: REDACT_PATHS, censor: '[oculto]' },
    formatters: { level: (label) => ({ level: label }) },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
  };
}
