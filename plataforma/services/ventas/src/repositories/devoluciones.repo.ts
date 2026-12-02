// SQL de devoluciones y su detalle (db/05_ventas_neon.sql). La tabla no está particionada: el pedido se
// referencia con (id_sede, id_pedido).
import { Where, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';
import type { Condicion } from '../schemas';

export type EstadoDevolucion = 'SOLICITADA' | 'APROBADA' | 'RECHAZADA';

export interface DevolucionRow {
  id_devolucion: number;
  id_sede: number;
  id_pedido: number;
  fecha_solicitud: string;
  motivo: string;
  estado: EstadoDevolucion;
  lineas: number;
  unidades: number;
}

export interface LineaDevolucionRow {
  id_producto: number;
  cantidad: number;
  condicion_producto: Condicion;
}

const SELECT = `SELECT v.id_devolucion, v.id_sede, v.id_pedido, v.fecha_solicitud, v.motivo, v.estado,
    coalesce(d.lineas, 0) AS lineas, coalesce(d.unidades, 0) AS unidades
  FROM devoluciones v
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS lineas, sum(cantidad)::int AS unidades
      FROM detalle_devolucion WHERE id_devolucion = v.id_devolucion) d ON true`;

export class DevolucionesRepository {
  constructor(private readonly pool: DbPool) {}

  async list(f: {
    id_sede?: number;
    estado?: string;
    id_pedido?: number;
    page: number;
    pageSize: number;
    sort?: string;
  }) {
    const w = new Where()
      .addIf(f.id_sede, (n) => `v.id_sede = $${n}`)
      .addIf(f.estado, (n) => `v.estado = $${n}`)
      .addIf(f.id_pedido, (n) => `v.id_pedido = $${n}`);
    const order = orderBy(f.sort, {
      columns: {
        id_devolucion: 'v.id_devolucion',
        fecha_solicitud: 'v.fecha_solicitud',
        estado: 'v.estado',
        id_pedido: 'v.id_pedido',
      },
      default: '-id_devolucion',
      tieBreaker: 'v.id_devolucion DESC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<DevolucionRow>(this.pool, `${SELECT} ${w.sql} ${order} ${lo.sql}`, lo.values),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n FROM devoluciones v ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]!.n };
  }

  async find(id: number, db: Queryable = this.pool) {
    const r = await db.query<DevolucionRow>(`${SELECT} WHERE v.id_devolucion = $1`, [id]);
    return r.rows[0] ?? null;
  }

  async delPedido(idSede: number, idPedido: number, db: Queryable = this.pool) {
    const r = await db.query<DevolucionRow>(
      `${SELECT} WHERE v.id_sede = $1 AND v.id_pedido = $2 ORDER BY v.id_devolucion`,
      [idSede, idPedido],
    );
    return r.rows;
  }

  async lock(db: Queryable, id: number) {
    const r = await db.query<{
      id_devolucion: number;
      id_sede: number;
      id_pedido: number;
      estado: EstadoDevolucion;
    }>(
      `SELECT id_devolucion, id_sede, id_pedido, estado FROM devoluciones WHERE id_devolucion = $1 FOR UPDATE`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async lineas(id: number, db: Queryable = this.pool) {
    const r = await db.query<LineaDevolucionRow>(
      `SELECT id_producto, cantidad, condicion_producto FROM detalle_devolucion
        WHERE id_devolucion = $1 ORDER BY id_producto`,
      [id],
    );
    return r.rows;
  }

  /** Líneas de varias devoluciones (para el detalle del pedido). */
  async lineasDe(ids: number[], db: Queryable = this.pool) {
    if (ids.length === 0) return new Map<number, LineaDevolucionRow[]>();
    const r = await db.query<LineaDevolucionRow & { id_devolucion: number }>(
      `SELECT id_devolucion, id_producto, cantidad, condicion_producto FROM detalle_devolucion
        WHERE id_devolucion = ANY($1::int[]) ORDER BY id_devolucion, id_producto`,
      [ids],
    );
    const m = new Map<number, LineaDevolucionRow[]>();
    for (const { id_devolucion, ...l } of r.rows) m.set(id_devolucion, [...(m.get(id_devolucion) ?? []), l]);
    return m;
  }

  async insert(
    db: Queryable,
    d: { id_sede: number; id_pedido: number; fecha_solicitud: string; motivo: string },
    lineas: { id_producto: number; cantidad: number; condicion_producto: Condicion }[],
  ) {
    const r = await db.query<{ id_devolucion: number }>(
      `INSERT INTO devoluciones (id_sede, id_pedido, fecha_solicitud, motivo, estado)
       VALUES ($1, $2, $3, $4, 'SOLICITADA') RETURNING id_devolucion`,
      [d.id_sede, d.id_pedido, d.fecha_solicitud, d.motivo],
    );
    const id = r.rows[0]!.id_devolucion;
    await db.query(
      `INSERT INTO detalle_devolucion (id_devolucion, id_producto, cantidad, condicion_producto)
       SELECT $1, x.id_producto, x.cantidad, x.condicion
         FROM unnest($2::int[], $3::int[], $4::text[]) AS x(id_producto, cantidad, condicion)`,
      [
        id,
        lineas.map((l) => l.id_producto),
        lineas.map((l) => l.cantidad),
        lineas.map((l) => l.condicion_producto),
      ],
    );
    return id;
  }

  async setEstado(db: Queryable, id: number, estado: EstadoDevolucion) {
    await db.query(`UPDATE devoluciones SET estado = $2 WHERE id_devolucion = $1`, [id, estado]);
  }
}
