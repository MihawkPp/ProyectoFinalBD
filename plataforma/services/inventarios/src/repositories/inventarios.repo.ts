// SQL de existencias, kardex (app_movimientos) e idempotencia (app_idempotencia).
// La tabla inventarios está particionada por id_sede: todas las escrituras incluyen la clave completa.
import { Where, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export interface InventarioRow {
  id_sede: number;
  id_almacen: number;
  id_producto: number;
  existencia_actual: number;
  stock_minimo: number;
  fecha_actualizacion: string;
}

export interface MovimientoRow {
  id_movimiento: number;
  fecha: string;
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE';
  id_sede: number;
  id_almacen: number;
  id_producto: number;
  cantidad: number;
  existencia_resultante: number;
  referencia: string;
  clave_idempotencia: string | null;
  motivo: string | null;
  id_usuario: number | null;
}

export interface Clave {
  id_sede: number;
  id_almacen: number;
  id_producto: number;
}

const COLS =
  'i.id_sede, i.id_almacen, i.id_producto, i.existencia_actual, i.stock_minimo, i.fecha_actualizacion';

export interface ListaInventario {
  id_sede?: number;
  id_almacen?: number;
  id_producto?: number;
  /** Productos permitidos (resuelto desde catálogo por categoría o búsqueda). */
  productos?: number[];
  bajoMinimo?: boolean;
  agotado?: boolean;
  page: number;
  pageSize: number;
  sort?: string;
}

export class InventariosRepository {
  constructor(private readonly pool: DbPool) {}

  private where(f: Omit<ListaInventario, 'page' | 'pageSize' | 'sort'>) {
    const w = new Where()
      .addIf(f.id_sede, (n) => `i.id_sede = $${n}`)
      .addIf(f.id_almacen, (n) => `i.id_almacen = $${n}`)
      .addIf(f.id_producto, (n) => `i.id_producto = $${n}`);
    if (f.productos) w.add((n) => `i.id_producto = ANY($${n}::int[])`, f.productos);
    if (f.bajoMinimo) w.clauses.push('i.existencia_actual < i.stock_minimo');
    if (f.agotado) w.clauses.push('i.existencia_actual = 0');
    return w;
  }

  async list(f: ListaInventario) {
    const w = this.where(f);
    const order = orderBy(f.sort, {
      columns: {
        existencia_actual: 'i.existencia_actual',
        stock_minimo: 'i.stock_minimo',
        faltante: '(i.stock_minimo - i.existencia_actual)',
        id_producto: 'i.id_producto',
        id_almacen: 'i.id_almacen',
        id_sede: 'i.id_sede',
        fecha_actualizacion: 'i.fecha_actualizacion',
      },
      default: 'id_sede,id_almacen,id_producto',
      tieBreaker: 'i.id_sede, i.id_almacen, i.id_producto',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<InventarioRow>(
        this.pool,
        `SELECT ${COLS} FROM inventarios i ${w.sql} ${order} ${lo.sql}`,
        lo.values,
      ),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n FROM inventarios i ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  /** Totales por sede para las tarjetas de alerta (respeta el mismo filtro de sede). */
  async resumen(idSede?: number) {
    const w = new Where().addIf(idSede, (n) => `id_sede = $${n}`);
    const r = await query<{
      id_sede: number;
      registros: number;
      unidades: number;
      agotados: number;
      bajo_minimo: number;
    }>(
      this.pool,
      `SELECT id_sede, count(*)::int AS registros, coalesce(sum(existencia_actual), 0)::int AS unidades,
              count(*) FILTER (WHERE existencia_actual = 0)::int AS agotados,
              count(*) FILTER (WHERE existencia_actual < stock_minimo)::int AS bajo_minimo
         FROM inventarios ${w.sql} GROUP BY id_sede ORDER BY id_sede`,
      w.values,
    );
    return r.rows;
  }

  async find(k: Clave, db: Queryable = this.pool) {
    const r = await db.query<InventarioRow>(
      `SELECT ${COLS} FROM inventarios i WHERE i.id_sede = $1 AND i.id_almacen = $2 AND i.id_producto = $3`,
      [k.id_sede, k.id_almacen, k.id_producto],
    );
    return r.rows[0] ?? null;
  }

  async existencias(idSede: number, idAlmacen: number, ids: number[]) {
    const r = await query<{ id_producto: number; existencia_actual: number; stock_minimo: number }>(
      this.pool,
      `SELECT id_producto, existencia_actual, stock_minimo FROM inventarios
        WHERE id_sede = $1 AND id_almacen = $2 AND id_producto = ANY($3::int[])`,
      [idSede, idAlmacen, ids],
    );
    return r.rows;
  }

  /** Bloquea las filas en el orden dado (el llamador las ordena para evitar interbloqueos). */
  async lock(db: Queryable, claves: Clave[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const k of claves) {
      const r = await db.query<{ existencia_actual: number }>(
        `SELECT existencia_actual FROM inventarios
          WHERE id_sede = $1 AND id_almacen = $2 AND id_producto = $3 FOR UPDATE`,
        [k.id_sede, k.id_almacen, k.id_producto],
      );
      if (r.rows[0]) out.set(key(k), r.rows[0].existencia_actual);
    }
    return out;
  }

  /** ENTRADA: crea la fila si no existe (stock_minimo toma el default 0 de la tabla). */
  async entrada(db: Queryable, k: Clave, cantidad: number): Promise<number> {
    const r = await db.query<{ existencia_actual: number }>(
      `INSERT INTO inventarios (id_sede, id_almacen, id_producto, existencia_actual, fecha_actualizacion)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (id_sede, id_almacen, id_producto)
       DO UPDATE SET existencia_actual = inventarios.existencia_actual + EXCLUDED.existencia_actual,
                     fecha_actualizacion = now()
       RETURNING existencia_actual`,
      [k.id_sede, k.id_almacen, k.id_producto, cantidad],
    );
    return r.rows[0]!.existencia_actual;
  }

  /** SALIDA: la base rechaza existencias negativas (ck_inv_existencia) como última barrera. */
  async salida(db: Queryable, k: Clave, cantidad: number): Promise<number | null> {
    const r = await db.query<{ existencia_actual: number }>(
      `UPDATE inventarios SET existencia_actual = existencia_actual - $4, fecha_actualizacion = now()
        WHERE id_sede = $1 AND id_almacen = $2 AND id_producto = $3
        RETURNING existencia_actual`,
      [k.id_sede, k.id_almacen, k.id_producto, cantidad],
    );
    return r.rows[0]?.existencia_actual ?? null;
  }

  /** AJUSTE: fija la existencia contada (crea la fila si no existía). */
  async fijar(db: Queryable, k: Clave, existencia: number): Promise<void> {
    await db.query(
      `INSERT INTO inventarios (id_sede, id_almacen, id_producto, existencia_actual, fecha_actualizacion)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (id_sede, id_almacen, id_producto)
       DO UPDATE SET existencia_actual = EXCLUDED.existencia_actual, fecha_actualizacion = now()`,
      [k.id_sede, k.id_almacen, k.id_producto, existencia],
    );
  }
}

export const key = (k: Clave) => `${k.id_sede}:${k.id_almacen}:${k.id_producto}`;

export class MovimientosRepository {
  constructor(private readonly pool: DbPool) {}

  async insert(db: Queryable, m: Omit<MovimientoRow, 'id_movimiento' | 'fecha'>): Promise<void> {
    await db.query(
      `INSERT INTO app_movimientos (tipo, id_sede, id_almacen, id_producto, cantidad, existencia_resultante,
                                    referencia, clave_idempotencia, motivo, id_usuario)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        m.tipo,
        m.id_sede,
        m.id_almacen,
        m.id_producto,
        m.cantidad,
        m.existencia_resultante,
        m.referencia,
        m.clave_idempotencia,
        m.motivo,
        m.id_usuario,
      ],
    );
  }

  async kardex(idAlmacen: number, idProducto: number, p: { page: number; pageSize: number }) {
    const [rows, count] = await Promise.all([
      query<MovimientoRow>(
        this.pool,
        `SELECT * FROM app_movimientos WHERE id_almacen = $1 AND id_producto = $2
          ORDER BY fecha DESC, id_movimiento DESC LIMIT $3 OFFSET $4`,
        [idAlmacen, idProducto, p.pageSize, (p.page - 1) * p.pageSize],
      ),
      query<{ n: number }>(
        this.pool,
        `SELECT count(*)::int AS n FROM app_movimientos WHERE id_almacen = $1 AND id_producto = $2`,
        [idAlmacen, idProducto],
      ),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  async porReferencia(referencia: string) {
    const r = await query<MovimientoRow>(
      this.pool,
      `SELECT * FROM app_movimientos WHERE referencia = $1 ORDER BY id_movimiento`,
      [referencia],
    );
    return r.rows;
  }
}

export interface IdempotenciaRow {
  clave: string;
  alcance: string;
  hash_solicitud: string;
  estado_http: number;
  respuesta: unknown;
}

export class IdempotenciaRepository {
  /** Serializa las llamadas con la misma clave dentro de la transacción (lock de transacción: válido con PgBouncer). */
  async lock(db: Queryable, clave: string) {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [clave]);
  }

  async find(db: Queryable, clave: string) {
    const r = await db.query<IdempotenciaRow>(
      'SELECT clave, alcance, hash_solicitud, estado_http, respuesta FROM app_idempotencia WHERE clave = $1',
      [clave],
    );
    return r.rows[0] ?? null;
  }

  async insert(db: Queryable, row: IdempotenciaRow) {
    await db.query(
      `INSERT INTO app_idempotencia (clave, alcance, hash_solicitud, estado_http, respuesta)
       VALUES ($1, $2, $3, $4, $5)`,
      [row.clave, row.alcance, row.hash_solicitud, row.estado_http, JSON.stringify(row.respuesta)],
    );
  }

  async setRespuesta(db: Queryable, clave: string, respuesta: unknown) {
    await db.query('UPDATE app_idempotencia SET respuesta = $2 WHERE clave = $1', [
      clave,
      JSON.stringify(respuesta),
    ]);
  }
}
