// Header Idempotency-Key para los POST que crean documentos (órdenes, recepciones, pedidos, pagos).
// Usa app_idempotencia (db/09_app_tables.sql) en la base del propio servicio.
// - Misma clave y mismo cuerpo con respuesta exitosa guardada: se devuelve esa respuesta (sin repetir efectos).
// - Misma clave con otro cuerpo: 422.
// - Misma clave mientras la primera sigue en curso (saga a medias): 409.
// - Si la primera terminó en error, la clave se puede reutilizar (se vuelve a ejecutar).
import { conflict, unprocessable } from './errors';
import type { Queryable } from './db';
import { sha256Hex } from './auth';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
const EN_CURSO = 202;

export type Inicio = { tipo: 'nueva'; clave: string } | { tipo: 'repetida'; status: number; body: unknown };

/** Clave efectiva: separa por operación y usuario para que dos usuarios no choquen con la misma cadena. */
export function claveIdempotencia(alcance: string, idUsuario: number, header: string): string {
  return `${alcance}:${idUsuario}:${header}`.slice(0, 200);
}

export function hashCuerpo(body: unknown): string {
  return sha256Hex(JSON.stringify(body ?? null));
}

/** Valida el header (8 a 120 caracteres visibles) o devuelve undefined si no viene. */
export function leerIdempotencyKey(headers: Record<string, unknown>): string | undefined {
  const v = headers[IDEMPOTENCY_HEADER];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !/^[\x21-\x7e]{8,120}$/.test(v))
    throw unprocessable('El header Idempotency-Key debe tener entre 8 y 120 caracteres visibles.', [
      { campo: 'Idempotency-Key', mensaje: 'Formato inválido' },
    ]);
  return v;
}

export class IdempotencyStore {
  /** Debe llamarse dentro de una transacción: el candado dura hasta el COMMIT. */
  async iniciar(db: Queryable, clave: string, alcance: string, hash: string): Promise<Inicio> {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [clave]);
    const r = await db.query<{ hash_solicitud: string; estado_http: number; respuesta: unknown }>(
      'SELECT hash_solicitud, estado_http, respuesta FROM app_idempotencia WHERE clave = $1',
      [clave],
    );
    const previa = r.rows[0];
    if (!previa) {
      await db.query(
        `INSERT INTO app_idempotencia (clave, alcance, hash_solicitud, estado_http, respuesta)
         VALUES ($1, $2, $3, $4, '{"en_curso":true}')`,
        [clave, alcance.slice(0, 60), hash, EN_CURSO],
      );
      return { tipo: 'nueva', clave };
    }
    if (previa.hash_solicitud !== hash)
      throw unprocessable('La clave Idempotency-Key ya se usó con otra solicitud distinta.', [
        { campo: 'Idempotency-Key', mensaje: 'Reutilizada con otro contenido' },
      ]);
    if (previa.estado_http === EN_CURSO)
      throw conflict(
        'Esta misma solicitud todavía se está procesando. Espere unos segundos y consulte el resultado.',
      );
    if (previa.estado_http < 400)
      return { tipo: 'repetida', status: previa.estado_http, body: previa.respuesta };
    await db.query(
      `UPDATE app_idempotencia SET estado_http = $2, respuesta = '{"en_curso":true}', creada = now() WHERE clave = $1`,
      [clave, EN_CURSO],
    );
    return { tipo: 'nueva', clave };
  }

  async terminar(db: Queryable, clave: string, status: number, body: unknown) {
    await db.query('UPDATE app_idempotencia SET estado_http = $2, respuesta = $3 WHERE clave = $1', [
      clave,
      status,
      JSON.stringify(body ?? null),
    ]);
  }
}
