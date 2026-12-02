// SQL de órdenes de compra, su detalle y recepciones (db/04_compras_neon.sql).
// Totales y subtotales se calculan en SQL (NUMERIC → string): nunca se suma dinero con float.
import { Where, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export type EstadoOrden = 'EMITIDA' | 'PARCIAL' | 'RECIBIDA' | 'CANCELADA';

export interface OrdenRow {
  id_orden_compra: number;
  id_proveedor: number;
  id_almacen_destino: number;
  id_empleado: number;
  fecha_orden: string;
  fecha_estimada: string;
  estado: EstadoOrden;
  lineas: number;
  unidades_solicitadas: number;
  unidades_recibidas: number;
  total: string;
  recepciones: number;
}

export interface LineaOrdenRow {
  id_producto: number;
  cantidad_solicitada: number;
  costo_unitario: string;
  subtotal: string;
  cantidad_recibida: number;
  cantidad_pendiente: number;
}

export interface RecepcionRow {
  id_recepcion: number;
  fecha_recepcion: string;
  estado: 'PARCIAL' | 'COMPLETA';
  lineas: { id_producto: number; cantidad_recibida: number }[];
}

export interface PendienteRow {
  id_orden_compra: number;
  id_proveedor: number;
  id_almacen_destino: number;
  fecha_orden: string;
  fecha_estimada: string;
  estado_orden: string;
  id_producto: number;
  cantidad_solicitada: number;
  cantidad_recibida: number;
  cantidad_pendiente: number;
}

const SELECT = `SELECT o.id_orden_compra, o.id_proveedor, o.id_almacen_destino, o.id_empleado, o.fecha_orden,
    o.fecha_estimada, o.estado,
    coalesce(d.lineas, 0) AS lineas, coalesce(d.unidades, 0) AS unidades_solicitadas,
    coalesce(r.recibidas, 0) AS unidades_recibidas, coalesce(d.total, 0)::numeric(16,2)::text AS total,
    coalesce(r.recepciones, 0) AS recepciones
  FROM ordenes_compra o
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS lineas, sum(cantidad_solicitada)::int AS unidades,
           sum(cantidad_solicitada * costo_unitario) AS total
      FROM detalle_orden_compra WHERE id_orden_compra = o.id_orden_compra) d ON true
  LEFT JOIN LATERAL (
    SELECT count(DISTINCT rc.id_recepcion)::int AS recepciones, sum(dr.cantidad_recibida)::int AS recibidas
      FROM recepciones_compra rc LEFT JOIN detalle_recepcion dr ON dr.id_recepcion = rc.id_recepcion
     WHERE rc.id_orden_compra = o.id_orden_compra) r ON true`;

export interface ListaOrdenes {
  estado?: string;
  abiertas?: boolean;
  id_proveedor?: number;
  proveedores?: number[];
  id_almacen_destino?: number;
  desde?: string;
  hasta?: string;
  id?: number;
  page: number;
  pageSize: number;
  sort?: string;
}

export class OrdenesRepository {
  constructor(private readonly pool: DbPool) {}

  async list(f: ListaOrdenes) {
    const w = new Where()
      .addIf(f.estado, (n) => `o.estado = $${n}`)
      .addIf(f.id_proveedor, (n) => `o.id_proveedor = $${n}`)
      .addIf(f.id_almacen_destino, (n) => `o.id_almacen_destino = $${n}`)
      .addIf(f.desde, (n) => `o.fecha_orden >= $${n}::date`)
      .addIf(f.hasta, (n) => `o.fecha_orden <= $${n}::date`);
    if (f.abiertas) w.clauses.push(`o.estado IN ('EMITIDA', 'PARCIAL')`);
    // q: número de orden o nombre de proveedor (resuelto a ids con la instantánea de catálogo)
    if (f.id !== undefined || f.proveedores) {
      const partes: string[] = [];
      if (f.id !== undefined) {
        w.values.push(f.id);
        partes.push(`o.id_orden_compra = $${w.values.length}`);
      }
      if (f.proveedores) {
        w.values.push(f.proveedores);
        partes.push(`o.id_proveedor = ANY($${w.values.length}::int[])`);
      }
      w.clauses.push(`(${partes.join(' OR ')})`);
    }
    const order = orderBy(f.sort, {
      columns: {
        id_orden_compra: 'o.id_orden_compra',
        fecha_orden: 'o.fecha_orden',
        fecha_estimada: 'o.fecha_estimada',
        estado: 'o.estado',
        total: 'd.total',
        id_proveedor: 'o.id_proveedor',
      },
      default: '-id_orden_compra',
      tieBreaker: 'o.id_orden_compra DESC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<OrdenRow>(this.pool, `${SELECT} ${w.sql} ${order} ${lo.sql}`, lo.values),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n FROM ordenes_compra o ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]!.n };
  }

  async find(id: number, db: Queryable = this.pool) {
    const r = await db.query<OrdenRow>(`${SELECT} WHERE o.id_orden_compra = $1`, [id]);
    return r.rows[0] ?? null;
  }

  /** Bloquea la orden: serializa recepciones y cancelaciones de la misma orden. */
  async lock(db: Queryable, id: number) {
    const r = await db.query<{ id_orden_compra: number; estado: EstadoOrden; id_almacen_destino: number }>(
      `SELECT id_orden_compra, estado, id_almacen_destino FROM ordenes_compra WHERE id_orden_compra = $1 FOR UPDATE`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  /** Líneas con lo recibido acumulado en todas las recepciones y lo pendiente. */
  async lineas(id: number, db: Queryable = this.pool) {
    const r = await db.query<LineaOrdenRow>(
      `SELECT d.id_producto, d.cantidad_solicitada, d.costo_unitario::text AS costo_unitario,
              (d.cantidad_solicitada * d.costo_unitario)::numeric(16,2)::text AS subtotal,
              coalesce(x.recibida, 0)::int AS cantidad_recibida,
              (d.cantidad_solicitada - coalesce(x.recibida, 0))::int AS cantidad_pendiente
         FROM detalle_orden_compra d
         LEFT JOIN (SELECT dr.id_producto, sum(dr.cantidad_recibida) AS recibida
                      FROM recepciones_compra rc JOIN detalle_recepcion dr ON dr.id_recepcion = rc.id_recepcion
                     WHERE rc.id_orden_compra = $1 GROUP BY dr.id_producto) x ON x.id_producto = d.id_producto
        WHERE d.id_orden_compra = $1
        ORDER BY d.id_producto`,
      [id],
    );
    return r.rows;
  }

  async recepciones(id: number, db: Queryable = this.pool) {
    const r = await db.query<RecepcionRow>(
      `SELECT rc.id_recepcion, rc.fecha_recepcion, rc.estado,
              coalesce(json_agg(json_build_object('id_producto', dr.id_producto, 'cantidad_recibida', dr.cantidad_recibida)
                ORDER BY dr.id_producto) FILTER (WHERE dr.id_producto IS NOT NULL), '[]') AS lineas
         FROM recepciones_compra rc LEFT JOIN detalle_recepcion dr ON dr.id_recepcion = rc.id_recepcion
        WHERE rc.id_orden_compra = $1
        GROUP BY rc.id_recepcion ORDER BY rc.id_recepcion`,
      [id],
    );
    return r.rows;
  }

  async contarRecepciones(db: Queryable, id: number) {
    const r = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM recepciones_compra WHERE id_orden_compra = $1',
      [id],
    );
    return r.rows[0]!.n;
  }

  async insert(
    db: Queryable,
    o: {
      id_proveedor: number;
      id_almacen_destino: number;
      id_empleado: number;
      fecha_orden: string;
      fecha_estimada: string;
    },
    items: { id_producto: number; cantidad: number; costo_unitario: string }[],
  ) {
    const r = await db.query<{ id_orden_compra: number }>(
      `INSERT INTO ordenes_compra (id_proveedor, id_almacen_destino, id_empleado, fecha_orden, fecha_estimada, estado)
       VALUES ($1, $2, $3, $4, $5, 'EMITIDA') RETURNING id_orden_compra`,
      [o.id_proveedor, o.id_almacen_destino, o.id_empleado, o.fecha_orden, o.fecha_estimada],
    );
    const id = r.rows[0]!.id_orden_compra;
    await db.query(
      `INSERT INTO detalle_orden_compra (id_orden_compra, id_producto, cantidad_solicitada, costo_unitario)
       SELECT $1, x.p, x.c, x.costo FROM unnest($2::int[], $3::int[], $4::numeric[]) AS x(p, c, costo)`,
      [id, items.map((i) => i.id_producto), items.map((i) => i.cantidad), items.map((i) => i.costo_unitario)],
    );
    return id;
  }

  async setEstado(db: Queryable, id: number, estado: EstadoOrden) {
    await db.query('UPDATE ordenes_compra SET estado = $2 WHERE id_orden_compra = $1', [id, estado]);
  }

  async insertRecepcion(
    db: Queryable,
    idOrden: number,
    fecha: string,
    estado: 'PARCIAL' | 'COMPLETA',
    items: { id_producto: number; cantidad: number }[],
  ) {
    const r = await db.query<{ id_recepcion: number }>(
      `INSERT INTO recepciones_compra (id_orden_compra, fecha_recepcion, estado) VALUES ($1, $2, $3)
       RETURNING id_recepcion`,
      [idOrden, fecha, estado],
    );
    const id = r.rows[0]!.id_recepcion;
    await db.query(
      `INSERT INTO detalle_recepcion (id_recepcion, id_producto, cantidad_recibida)
       SELECT $1, x.p, x.c FROM unnest($2::int[], $3::int[]) AS x(p, c)`,
      [id, items.map((i) => i.id_producto), items.map((i) => i.cantidad)],
    );
    return id;
  }

  /** Vista local vista_compras_pendientes (órdenes EMITIDA/PARCIAL con cantidad pendiente). */
  async pendientes(f: {
    id_proveedor?: number;
    id_almacen_destino?: number;
    id_producto?: number;
    productos?: number[];
    page: number;
    pageSize: number;
    sort?: string;
  }) {
    const w = new Where()
      .addIf(f.id_proveedor, (n) => `v.id_proveedor = $${n}`)
      .addIf(f.id_almacen_destino, (n) => `v.id_almacen_destino = $${n}`)
      .addIf(f.id_producto, (n) => `v.id_producto = $${n}`);
    if (f.productos) w.add((n) => `v.id_producto = ANY($${n}::int[])`, f.productos);
    const order = orderBy(f.sort, {
      columns: {
        id_orden_compra: 'v.id_orden_compra',
        fecha_estimada: 'v.fecha_estimada',
        fecha_orden: 'v.fecha_orden',
        cantidad_pendiente: 'v.cantidad_pendiente',
        id_producto: 'v.id_producto',
      },
      default: 'fecha_estimada',
      tieBreaker: 'v.id_orden_compra, v.id_producto',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<PendienteRow>(
        this.pool,
        `SELECT v.id_orden_compra, v.id_proveedor, v.id_almacen_destino, v.fecha_orden, v.fecha_estimada,
                v.estado_orden, v.id_producto, v.cantidad_solicitada::int, v.cantidad_recibida::int,
                v.cantidad_pendiente::int
           FROM vista_compras_pendientes v ${w.sql} ${order} ${lo.sql}`,
        lo.values,
      ),
      query<{ n: number; unidades: number }>(
        this.pool,
        `SELECT count(*)::int AS n, coalesce(sum(v.cantidad_pendiente), 0)::int AS unidades
           FROM vista_compras_pendientes v ${w.sql}`,
        w.values,
      ),
    ]);
    return { rows: rows.rows, total: count.rows[0]!.n, unidades: count.rows[0]!.unidades };
  }
}
