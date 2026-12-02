// SQL de pedidos, su detalle y pagos (db/05_ventas_neon.sql).
// Totales, pagado y saldo se calculan en SQL (NUMERIC → string): nunca se suma dinero con float.
// Toda consulta por pedido filtra por id_sede (PK compuesta y particiones por sede).
import { Where, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';
import type { EstadoPedido } from '../schemas';

export interface PedidoRow {
  id_sede: number;
  id_pedido: number;
  id_almacen: number;
  id_cliente: number;
  id_empleado: number;
  fecha_pedido: string;
  estado: EstadoPedido;
  total: string;
  pagado: string;
  pagos_pendientes: string;
  saldo: string;
  lineas: number;
  unidades: number;
}

export interface LineaPedidoRow {
  id_producto: number;
  cantidad: number;
  precio_unitario: string;
  subtotal: string;
  /** Unidades ya comprometidas en devoluciones SOLICITADA o APROBADA. */
  devuelto: number;
}

export interface PagoRow {
  id_sede: number;
  id_pago: number;
  id_pedido: number;
  fecha_pago: string;
  valor: string;
  medio_pago: string;
  estado: 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';
}

const FROM = `FROM pedidos_venta p
  LEFT JOIN LATERAL (
    SELECT sum(valor) FILTER (WHERE estado = 'CONFIRMADO') AS confirmado,
           sum(valor) FILTER (WHERE estado = 'PENDIENTE') AS pendiente
      FROM pagos WHERE id_sede = p.id_sede AND id_pedido = p.id_pedido) pg ON true`;

const SELECT = `SELECT p.id_sede, p.id_pedido, p.id_almacen, p.id_cliente, p.id_empleado, p.fecha_pedido, p.estado,
    p.total_registrado AS total,
    coalesce(pg.confirmado, 0)::numeric(16,2)::text AS pagado,
    coalesce(pg.pendiente, 0)::numeric(16,2)::text AS pagos_pendientes,
    (CASE WHEN p.estado = 'ANULADO' THEN 0
          ELSE greatest(p.total_registrado - coalesce(pg.confirmado, 0), 0) END)::numeric(16,2)::text AS saldo,
    coalesce(d.lineas, 0) AS lineas, coalesce(d.unidades, 0) AS unidades
  ${FROM}
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS lineas, sum(cantidad)::int AS unidades
      FROM detalle_pedido WHERE id_sede = p.id_sede AND id_pedido = p.id_pedido) d ON true`;

export interface ListaPedidos {
  id_sede?: number;
  estado?: string;
  abiertos?: boolean;
  id_cliente?: number;
  id_almacen?: number;
  desde?: string;
  hasta?: string;
  con_saldo?: boolean;
  /** búsqueda: número de pedido o clientes cuyo nombre/documento coincide */
  id?: number;
  clientes?: number[];
  page: number;
  pageSize: number;
  sort?: string;
}

export class PedidosRepository {
  constructor(private readonly pool: DbPool) {}

  async list(f: ListaPedidos) {
    const w = new Where()
      .addIf(f.id_sede, (n) => `p.id_sede = $${n}`)
      .addIf(f.estado, (n) => `p.estado = $${n}`)
      .addIf(f.id_cliente, (n) => `p.id_cliente = $${n}`)
      .addIf(f.id_almacen, (n) => `p.id_almacen = $${n}`)
      .addIf(f.desde, (n) => `p.fecha_pedido >= $${n}::date`)
      .addIf(f.hasta, (n) => `p.fecha_pedido <= $${n}::date`);
    if (f.abiertos) w.clauses.push(`p.estado IN ('PENDIENTE', 'CONFIRMADO', 'DESPACHADO')`);
    if (f.con_saldo)
      w.clauses.push(`p.estado <> 'ANULADO' AND p.total_registrado - coalesce(pg.confirmado, 0) > 0`);
    if (f.id !== undefined || f.clientes) {
      const partes: string[] = [];
      if (f.id !== undefined) {
        w.values.push(f.id);
        partes.push(`p.id_pedido = $${w.values.length}`);
      }
      if (f.clientes) {
        w.values.push(f.clientes);
        partes.push(`p.id_cliente = ANY($${w.values.length}::int[])`);
      }
      w.clauses.push(`(${partes.join(' OR ')})`);
    }
    const order = orderBy(f.sort, {
      columns: {
        id_pedido: 'p.id_pedido',
        fecha_pedido: 'p.fecha_pedido',
        estado: 'p.estado',
        total: 'p.total_registrado',
        id_sede: 'p.id_sede',
        id_cliente: 'p.id_cliente',
      },
      default: '-fecha_pedido',
      tieBreaker: 'p.id_pedido DESC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<PedidoRow>(this.pool, `${SELECT} ${w.sql} ${order} ${lo.sql}`, lo.values),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n ${FROM} ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]!.n };
  }

  async find(idSede: number, idPedido: number, db: Queryable = this.pool) {
    const r = await db.query<PedidoRow>(`${SELECT} WHERE p.id_sede = $1 AND p.id_pedido = $2`, [
      idSede,
      idPedido,
    ]);
    return r.rows[0] ?? null;
  }

  /** Bloquea el pedido: serializa transiciones, pagos y devoluciones del mismo pedido. */
  async lock(db: Queryable, idSede: number, idPedido: number) {
    const r = await db.query<{
      id_sede: number;
      id_pedido: number;
      id_almacen: number;
      estado: EstadoPedido;
      total_registrado: string;
    }>(
      `SELECT id_sede, id_pedido, id_almacen, estado, total_registrado FROM pedidos_venta
        WHERE id_sede = $1 AND id_pedido = $2 FOR UPDATE`,
      [idSede, idPedido],
    );
    return r.rows[0] ?? null;
  }

  async lineas(idSede: number, idPedido: number, db: Queryable = this.pool) {
    const r = await db.query<LineaPedidoRow>(
      `SELECT d.id_producto, d.cantidad, d.precio_unitario,
              (d.cantidad * d.precio_unitario)::numeric(16,2)::text AS subtotal,
              coalesce((SELECT sum(dd.cantidad)::int FROM detalle_devolucion dd
                          JOIN devoluciones v ON v.id_devolucion = dd.id_devolucion
                         WHERE v.id_sede = d.id_sede AND v.id_pedido = d.id_pedido
                           AND dd.id_producto = d.id_producto
                           AND v.estado IN ('SOLICITADA', 'APROBADA')), 0) AS devuelto
         FROM detalle_pedido d
        WHERE d.id_sede = $1 AND d.id_pedido = $2
        ORDER BY d.id_producto`,
      [idSede, idPedido],
    );
    return r.rows;
  }

  /** Inserta cabecera y detalle; total_registrado = Σ cantidad × precio_unitario (en SQL). */
  async insert(
    db: Queryable,
    p: { id_sede: number; id_almacen: number; id_cliente: number; id_empleado: number; fecha_pedido: string },
    lineas: { id_producto: number; cantidad: number; precio_unitario: string }[],
  ) {
    const r = await db.query<{ id_pedido: number }>(
      `INSERT INTO pedidos_venta (id_sede, id_almacen, id_cliente, id_empleado, fecha_pedido, estado)
       VALUES ($1, $2, $3, $4, $5, 'PENDIENTE') RETURNING id_pedido`,
      [p.id_sede, p.id_almacen, p.id_cliente, p.id_empleado, p.fecha_pedido],
    );
    const idPedido = r.rows[0]!.id_pedido;
    await db.query(
      `INSERT INTO detalle_pedido (id_sede, id_pedido, id_producto, cantidad, precio_unitario)
       SELECT $1, $2, x.id_producto, x.cantidad, x.precio_unitario
         FROM unnest($3::int[], $4::int[], $5::numeric[]) AS x(id_producto, cantidad, precio_unitario)`,
      [
        p.id_sede,
        idPedido,
        lineas.map((l) => l.id_producto),
        lineas.map((l) => l.cantidad),
        lineas.map((l) => l.precio_unitario),
      ],
    );
    await db.query(
      `UPDATE pedidos_venta pv SET total_registrado = coalesce(
         (SELECT sum(cantidad * precio_unitario) FROM detalle_pedido d
           WHERE d.id_sede = pv.id_sede AND d.id_pedido = pv.id_pedido), 0)
        WHERE pv.id_sede = $1 AND pv.id_pedido = $2`,
      [p.id_sede, idPedido],
    );
    return idPedido;
  }

  async setEstado(db: Queryable, idSede: number, idPedido: number, estado: EstadoPedido) {
    await db.query(`UPDATE pedidos_venta SET estado = $3 WHERE id_sede = $1 AND id_pedido = $2`, [
      idSede,
      idPedido,
      estado,
    ]);
  }

  // ---------- pagos ----------

  async pagos(idSede: number, idPedido: number, db: Queryable = this.pool) {
    const r = await db.query<PagoRow>(
      `SELECT id_sede, id_pago, id_pedido, fecha_pago, valor, medio_pago, estado
         FROM pagos WHERE id_sede = $1 AND id_pedido = $2 ORDER BY id_pago`,
      [idSede, idPedido],
    );
    return r.rows;
  }

  async lockPago(db: Queryable, idSede: number, idPago: number) {
    const r = await db.query<PagoRow>(
      `SELECT id_sede, id_pago, id_pedido, fecha_pago, valor, medio_pago, estado
         FROM pagos WHERE id_sede = $1 AND id_pago = $2 FOR UPDATE`,
      [idSede, idPago],
    );
    return r.rows[0] ?? null;
  }

  /** Σ CONFIRMADO y Σ PENDIENTE de un pedido (como texto NUMERIC). */
  async sumasPagos(db: Queryable, idSede: number, idPedido: number) {
    const r = await db.query<{ confirmado: string; pendiente: string }>(
      `SELECT coalesce(sum(valor) FILTER (WHERE estado = 'CONFIRMADO'), 0)::numeric(16,2)::text AS confirmado,
              coalesce(sum(valor) FILTER (WHERE estado = 'PENDIENTE'), 0)::numeric(16,2)::text AS pendiente
         FROM pagos WHERE id_sede = $1 AND id_pedido = $2`,
      [idSede, idPedido],
    );
    return r.rows[0]!;
  }

  async insertPago(
    db: Queryable,
    p: { id_sede: number; id_pedido: number; fecha_pago: string; valor: string; medio_pago: string },
  ) {
    const r = await db.query<PagoRow>(
      `INSERT INTO pagos (id_sede, id_pedido, fecha_pago, valor, medio_pago, estado)
       VALUES ($1, $2, $3, $4, $5, 'PENDIENTE')
       RETURNING id_sede, id_pago, id_pedido, fecha_pago, valor, medio_pago, estado`,
      [p.id_sede, p.id_pedido, p.fecha_pago, p.valor, p.medio_pago],
    );
    return r.rows[0]!;
  }

  async setEstadoPago(db: Queryable, idSede: number, idPago: number, estado: 'CONFIRMADO' | 'RECHAZADO') {
    const r = await db.query<PagoRow>(
      `UPDATE pagos SET estado = $3 WHERE id_sede = $1 AND id_pago = $2
       RETURNING id_sede, id_pago, id_pedido, fecha_pago, valor, medio_pago, estado`,
      [idSede, idPago, estado],
    );
    return r.rows[0]!;
  }
}
