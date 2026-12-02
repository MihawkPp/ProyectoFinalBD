// SQL de transferencias y su detalle (estados y fechas validados también por CHECK en la base).
import { Where, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export interface TransferenciaRow {
  id_transferencia: number;
  id_almacen_origen: number;
  id_almacen_destino: number;
  fecha_solicitud: string;
  fecha_despacho: string | null;
  fecha_recepcion: string | null;
  estado: 'SOLICITADA' | 'DESPACHADA' | 'RECIBIDA' | 'CANCELADA';
  lineas: number;
  unidades_enviadas: number;
  unidades_recibidas: number | null;
}

export interface DetalleRow {
  id_producto: number;
  cantidad_enviada: number;
  cantidad_recibida: number | null;
}

const SELECT = `SELECT t.id_transferencia, t.id_almacen_origen, t.id_almacen_destino, t.fecha_solicitud,
    t.fecha_despacho, t.fecha_recepcion, t.estado,
    (SELECT count(*)::int FROM detalle_transferencia d WHERE d.id_transferencia = t.id_transferencia) AS lineas,
    (SELECT coalesce(sum(d.cantidad_enviada), 0)::int FROM detalle_transferencia d WHERE d.id_transferencia = t.id_transferencia) AS unidades_enviadas,
    (SELECT sum(d.cantidad_recibida)::int FROM detalle_transferencia d WHERE d.id_transferencia = t.id_transferencia) AS unidades_recibidas
  FROM transferencias t`;

export interface ListaTransferencias {
  estado?: string;
  id_almacen_origen?: number;
  id_almacen_destino?: number;
  /** Almacenes de una sede: la transferencia se ve si el origen O el destino está entre ellos. */
  almacenesSede?: number[];
  desde?: string;
  hasta?: string;
  page: number;
  pageSize: number;
  sort?: string;
}

export class TransferenciasRepository {
  constructor(private readonly pool: DbPool) {}

  async list(f: ListaTransferencias) {
    const w = new Where()
      .addIf(f.estado, (n) => `t.estado = $${n}`)
      .addIf(f.id_almacen_origen, (n) => `t.id_almacen_origen = $${n}`)
      .addIf(f.id_almacen_destino, (n) => `t.id_almacen_destino = $${n}`)
      .addIf(f.desde, (n) => `t.fecha_solicitud >= $${n}::date`)
      .addIf(f.hasta, (n) => `t.fecha_solicitud <= $${n}::date`);
    if (f.almacenesSede)
      w.add(
        (n) => `(t.id_almacen_origen = ANY($${n}::int[]) OR t.id_almacen_destino = ANY($${n}::int[]))`,
        f.almacenesSede,
      );
    const order = orderBy(f.sort, {
      columns: {
        id_transferencia: 't.id_transferencia',
        fecha_solicitud: 't.fecha_solicitud',
        fecha_despacho: 't.fecha_despacho',
        estado: 't.estado',
      },
      default: '-id_transferencia',
      tieBreaker: 't.id_transferencia DESC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<TransferenciaRow>(this.pool, `${SELECT} ${w.sql} ${order} ${lo.sql}`, lo.values),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n FROM transferencias t ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  async find(id: number, db: Queryable = this.pool) {
    const r = await db.query<TransferenciaRow>(`${SELECT} WHERE t.id_transferencia = $1`, [id]);
    return r.rows[0] ?? null;
  }

  async lockEstado(db: Queryable, id: number) {
    const r = await db.query<
      Pick<TransferenciaRow, 'id_transferencia' | 'estado' | 'id_almacen_origen' | 'id_almacen_destino'>
    >(
      `SELECT id_transferencia, estado, id_almacen_origen, id_almacen_destino FROM transferencias
        WHERE id_transferencia = $1 FOR UPDATE`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async detalle(id: number, db: Queryable = this.pool) {
    const r = await db.query<DetalleRow>(
      `SELECT id_producto, cantidad_enviada, cantidad_recibida FROM detalle_transferencia
        WHERE id_transferencia = $1 ORDER BY id_producto`,
      [id],
    );
    return r.rows;
  }

  async insert(
    db: Queryable,
    t: { id_almacen_origen: number; id_almacen_destino: number; fecha_solicitud: string },
    items: { id_producto: number; cantidad: number }[],
  ): Promise<number> {
    const r = await db.query<{ id_transferencia: number }>(
      `INSERT INTO transferencias (id_almacen_origen, id_almacen_destino, fecha_solicitud, estado)
       VALUES ($1, $2, $3, 'SOLICITADA') RETURNING id_transferencia`,
      [t.id_almacen_origen, t.id_almacen_destino, t.fecha_solicitud],
    );
    const id = r.rows[0]!.id_transferencia;
    await db.query(
      `INSERT INTO detalle_transferencia (id_transferencia, id_producto, cantidad_enviada)
       SELECT $1, x.id_producto, x.cantidad FROM unnest($2::int[], $3::int[]) AS x(id_producto, cantidad)`,
      [id, items.map((i) => i.id_producto), items.map((i) => i.cantidad)],
    );
    return id;
  }

  async despachar(db: Queryable, id: number, fecha: string) {
    await db.query(
      `UPDATE transferencias SET estado = 'DESPACHADA', fecha_despacho = $2 WHERE id_transferencia = $1`,
      [id, fecha],
    );
  }

  async recibir(
    db: Queryable,
    id: number,
    fecha: string,
    recibidos: { id_producto: number; cantidad_recibida: number }[],
  ) {
    await db.query(
      `UPDATE detalle_transferencia d SET cantidad_recibida = x.cantidad
         FROM unnest($2::int[], $3::int[]) AS x(id_producto, cantidad)
        WHERE d.id_transferencia = $1 AND d.id_producto = x.id_producto`,
      [id, recibidos.map((r) => r.id_producto), recibidos.map((r) => r.cantidad_recibida)],
    );
    await db.query(
      `UPDATE transferencias SET estado = 'RECIBIDA', fecha_recepcion = $2 WHERE id_transferencia = $1`,
      [id, fecha],
    );
  }

  async cancelar(db: Queryable, id: number) {
    await db.query(`UPDATE transferencias SET estado = 'CANCELADA' WHERE id_transferencia = $1`, [id]);
  }

  /** Líneas en tránsito con días transcurridos contra hoy y contra la fecha de corte. */
  async enTransito(hoy: string, corte: string, almacenesSede?: number[]) {
    const w = new Where();
    w.clauses.push(`t.estado = 'DESPACHADA'`, 't.fecha_recepcion IS NULL');
    if (almacenesSede)
      w.add(
        (n) => `(t.id_almacen_origen = ANY($${n}::int[]) OR t.id_almacen_destino = ANY($${n}::int[]))`,
        almacenesSede,
      );
    const n = w.values.length;
    const r = await query<{
      id_transferencia: number;
      id_almacen_origen: number;
      id_almacen_destino: number;
      fecha_solicitud: string;
      fecha_despacho: string;
      id_producto: number;
      cantidad_enviada: number;
      dias_hoy: number;
      dias_corte: number;
    }>(
      this.pool,
      `SELECT t.id_transferencia, t.id_almacen_origen, t.id_almacen_destino, t.fecha_solicitud, t.fecha_despacho,
              d.id_producto, d.cantidad_enviada,
              ($${n + 1}::date - t.fecha_despacho) AS dias_hoy,
              ($${n + 2}::date - t.fecha_despacho) AS dias_corte
         FROM transferencias t JOIN detalle_transferencia d USING (id_transferencia)
         ${w.sql} ORDER BY t.fecha_despacho, t.id_transferencia, d.id_producto`,
      [...w.values, hoy, corte],
    );
    return r.rows;
  }
}
