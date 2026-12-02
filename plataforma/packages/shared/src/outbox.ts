// app_outbox (db/09_app_tables.sql): pasos de saga hacia inventarios y su reintento (compras y ventas).
import type { DbPool, Queryable } from './db';

export type EstadoEvento = 'PENDIENTE' | 'PROCESANDO' | 'COMPLETADO' | 'FALLIDO';

export interface EventoRow<P = unknown> {
  id_evento: number;
  agregado: string;
  referencia: string;
  operacion: string;
  clave_idempotencia: string;
  payload: P;
  estado: EstadoEvento;
  intentos: number;
  ultimo_error: string | null;
  creado: string;
}

const COLS = `id_evento, agregado, referencia, operacion, clave_idempotencia, payload, estado, intentos,
  ultimo_error, creado`;

export class OutboxRepository {
  constructor(private readonly pool: DbPool) {}

  async findByClave<P>(db: Queryable, clave: string, forUpdate = false) {
    const r = await db.query<EventoRow<P>>(
      `SELECT ${COLS} FROM app_outbox WHERE clave_idempotencia = $1${forUpdate ? ' FOR UPDATE' : ''}`,
      [clave],
    );
    return r.rows[0] ?? null;
  }

  /** Crea el evento (o reutiliza uno FALLIDO con la misma clave) y lo reserva 60 s para esta petición. */
  async registrar<P>(
    db: Queryable,
    e: { agregado: string; referencia: string; operacion: string; clave: string; payload: P },
  ) {
    const r = await db.query<EventoRow<P>>(
      `INSERT INTO app_outbox (agregado, referencia, operacion, clave_idempotencia, payload, proximo_intento)
       VALUES ($1, $2, $3, $4, $5, now() + interval '60 seconds')
       ON CONFLICT (clave_idempotencia) DO UPDATE
         SET payload = EXCLUDED.payload, estado = 'PENDIENTE', ultimo_error = NULL, actualizado = now(),
             proximo_intento = EXCLUDED.proximo_intento
       RETURNING ${COLS}`,
      [e.agregado, e.referencia, e.operacion, e.clave, JSON.stringify(e.payload)],
    );
    return r.rows[0]!;
  }

  async reservar(db: Queryable, id: number) {
    await db.query(
      `UPDATE app_outbox SET proximo_intento = now() + interval '60 seconds', actualizado = now() WHERE id_evento = $1`,
      [id],
    );
  }

  async completar(db: Queryable, id: number, resultado: unknown) {
    await db.query(
      `UPDATE app_outbox SET estado = 'COMPLETADO', actualizado = now(), ultimo_error = NULL,
              payload = payload || jsonb_build_object('resultado', $2::jsonb)
        WHERE id_evento = $1`,
      [id, JSON.stringify(resultado)],
    );
  }

  async fallido(id: number, error: string) {
    await this.pool.query(
      `UPDATE app_outbox SET estado = 'FALLIDO', actualizado = now(), ultimo_error = $2 WHERE id_evento = $1`,
      [id, error.slice(0, 500)],
    );
  }

  /** Error transitorio (inventarios no respondió): queda PENDIENTE con el próximo intento más adelante. */
  async posponer(id: number, error: string) {
    await this.pool.query(
      `UPDATE app_outbox SET intentos = intentos + 1, actualizado = now(), ultimo_error = $2,
              proximo_intento = now() + make_interval(secs => least(30 * power(2, intentos), 900))
        WHERE id_evento = $1`,
      [id, error.slice(0, 500)],
    );
  }

  /** Toma hasta `n` eventos vencidos y los reserva (SKIP LOCKED: varias instancias no chocan). */
  async tomarVencidos<P>(n = 10) {
    const r = await this.pool.query<EventoRow<P>>(
      `UPDATE app_outbox SET proximo_intento = now() + interval '60 seconds', actualizado = now()
        WHERE id_evento IN (
          SELECT id_evento FROM app_outbox
           WHERE estado = 'PENDIENTE' AND proximo_intento <= now()
           ORDER BY id_evento LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING ${COLS}`,
      [n],
    );
    return r.rows;
  }

  /** Recepción pendiente de confirmar con inventarios para una orden (se muestra en el detalle). */
  async pendienteDe<P>(agregado: string, prefijoReferencia: string) {
    const r = await this.pool.query<EventoRow<P>>(
      `SELECT ${COLS} FROM app_outbox
        WHERE agregado = $1 AND referencia LIKE $2 AND estado IN ('PENDIENTE', 'PROCESANDO')
        ORDER BY id_evento DESC LIMIT 1`,
      [agregado, prefijoReferencia.replace(/[\\%_]/g, (c) => '\\' + c) + '%'],
    );
    return r.rows[0] ?? null;
  }
}
