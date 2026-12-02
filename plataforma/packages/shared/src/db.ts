// Pool de PostgreSQL para Neon (cadena -pooler, PgBouncer en modo transacción).
// - Sin estado de sesión: solo SET LOCAL dentro de transacciones.
// - Consultas sin `name` (sentencias preparadas anónimas): seguras con PgBouncer.
// - Reintentos con backoff ante errores de conexión (Neon suspende el cómputo).
import pg from 'pg';
import type { Logger } from 'pino';

const { Pool, types } = pg;

// NUMERIC (1700) se queda como string: el dinero nunca pasa por float.
types.setTypeParser(1700, (v) => v);
// INT8 (20): los ids de pedido/pago caben en Number.MAX_SAFE_INTEGER.
types.setTypeParser(20, (v) => Number(v));
// DATE (1082): se entrega como 'YYYY-MM-DD' sin convertir a Date (evita desfases de zona).
types.setTypeParser(1082, (v) => v);
// TIMESTAMP sin zona (1114): se interpreta como UTC.
types.setTypeParser(1114, (v) => new Date(v.replace(' ', 'T') + 'Z').toISOString());

export type Queryable = Pick<pg.PoolClient, 'query'>;
export type DbPool = pg.Pool;

export interface PoolOptions {
  connectionString: string;
  max?: number;
  application_name?: string;
  logger?: Logger;
}

export function createPool(opts: PoolOptions): DbPool {
  const pool = new Pool({
    connectionString: opts.connectionString,
    max: opts.max ?? 4,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 60_000,
    application_name: opts.application_name,
    keepAlive: true,
  });
  pool.on('error', (err) =>
    opts.logger?.warn({ err: { message: err.message } }, 'error en conexión inactiva del pool'),
  );
  return pool;
}

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  '57P01', // admin_shutdown (Neon suspende el cómputo)
  '57P03', // cannot_connect_now
  '08000',
  '08003',
  '08006',
  '08001',
  '08004',
]);

export function isConnectionError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const code = (e as { code?: string }).code;
  if (code && CONNECTION_ERROR_CODES.has(code)) return true;
  return /timeout exceeded when trying to connect|Connection terminated|connect ETIMEDOUT/i.test(e.message);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ejecuta `fn` con reintentos (3 intentos, backoff 300 ms · 2^n) solo ante errores de conexión. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 300): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!isConnectionError(e) || i === attempts - 1) throw e;
      await sleep(baseMs * 2 ** i);
    }
  }
  throw last;
}

export async function query<R extends pg.QueryResultRow = pg.QueryResultRow>(
  pool: DbPool,
  text: string,
  values: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  return withRetry(() => pool.query<R>(text, values));
}

/** Transacción con reintento de conexión solo antes de empezar (nunca reintenta un COMMIT). */
export async function withTransaction<T>(
  pool: DbPool,
  fn: (client: pg.PoolClient) => Promise<T>,
  opts: { readOnly?: boolean; statementTimeout?: string } = {},
): Promise<T> {
  const client = await withRetry(() => pool.connect());
  try {
    await client.query(opts.readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
    if (opts.statementTimeout) {
      if (!/^\d+(ms|s)$/.test(opts.statementTimeout)) throw new Error('statementTimeout inválido');
      await client.query(`SET LOCAL statement_timeout = '${opts.statementTimeout}'`);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export type ReadyState =
  { estado: 'lista' } | { estado: 'despertando'; detalle: string } | { estado: 'caida'; detalle: string };

/** Distingue "base despertando" (timeout / suspensión de Neon) de "base caída" (credenciales, DNS, SQL). */
export async function checkReady(pool: DbPool, timeoutMs = 4_000): Promise<ReadyState> {
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      sleep(timeoutMs).then(() => {
        throw Object.assign(new Error('timeout exceeded when trying to connect'), { code: 'ETIMEDOUT' });
      }),
    ]);
    return { estado: 'lista' };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'ETIMEDOUT' || code === '57P01' || code === '57P03' || code === 'ECONNRESET') {
      return { estado: 'despertando', detalle: 'La base de datos se está reactivando.' };
    }
    return {
      estado: 'caida',
      detalle: code === '28P01' ? 'Credenciales rechazadas.' : 'No se pudo consultar la base.',
    };
  }
}
