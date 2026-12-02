import { Where, likePattern, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export interface EmpleadoRow {
  id_empleado: number;
  id_sede: number;
  num_documento: string;
  nombre_completo: string;
  cargo: string;
  correo: string;
  estado: string;
  id_usuario: number | null;
  nombre_usuario: string | null;
  rol: string | null;
}

const COLS = `e.id_empleado, e.id_sede, e.num_documento, e.nombre_completo, e.cargo, e.correo, e.estado,
  u.id_usuario, u.nombre_usuario, u.rol`;
const FROM = `FROM empleados e LEFT JOIN usuarios u ON u.id_empleado = e.id_empleado`;

export class EmpleadosRepository {
  constructor(private readonly pool: DbPool) {}

  async findById(id: number, db: Queryable = this.pool): Promise<EmpleadoRow | null> {
    const r = await db.query<EmpleadoRow>(`SELECT ${COLS} ${FROM} WHERE e.id_empleado = $1`, [id]);
    return r.rows[0] ?? null;
  }

  /** Datos públicos mínimos para otros servicios (nombres en compras y ventas). */
  async lookup(ids: number[]) {
    const r = await query<{
      id_empleado: number;
      id_sede: number;
      nombre_completo: string;
      cargo: string;
      estado: string;
    }>(
      this.pool,
      `SELECT id_empleado, id_sede, nombre_completo, cargo, estado FROM empleados
        WHERE id_empleado = ANY($1::int[]) ORDER BY id_empleado`,
      [ids],
    );
    return r.rows;
  }

  async list(f: {
    q?: string;
    id_sede?: number;
    estado?: string;
    cargo?: string;
    page: number;
    pageSize: number;
    sort?: string;
  }) {
    const w = new Where()
      .addIf(f.id_sede, (n) => `e.id_sede = $${n}`)
      .addIf(f.estado, (n) => `e.estado = $${n}`)
      .addIf(f.cargo, (n) => `e.cargo = $${n}`);
    if (f.q) {
      w.add(
        (n) => `(e.nombre_completo ILIKE $${n} OR e.num_documento ILIKE $${n} OR e.correo ILIKE $${n})`,
        likePattern(f.q),
      );
    }
    const order = orderBy(f.sort, {
      columns: {
        id_empleado: 'e.id_empleado',
        nombre: 'e.nombre_completo',
        id_sede: 'e.id_sede',
        cargo: 'e.cargo',
        estado: 'e.estado',
      },
      default: 'id_empleado',
      tieBreaker: 'e.id_empleado ASC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<EmpleadoRow>(this.pool, `SELECT ${COLS} ${FROM} ${w.sql} ${order} ${lo.sql}`, lo.values),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n ${FROM} ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  async create(
    d: Omit<EmpleadoRow, 'id_empleado' | 'id_usuario' | 'nombre_usuario' | 'rol'>,
  ): Promise<number> {
    const r = await query<{ id_empleado: number }>(
      this.pool,
      `INSERT INTO empleados (id_sede, num_documento, nombre_completo, cargo, correo, estado)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id_empleado`,
      [d.id_sede, d.num_documento, d.nombre_completo, d.cargo, d.correo, d.estado],
    );
    return r.rows[0]!.id_empleado;
  }

  async update(
    id: number,
    d: Partial<Pick<EmpleadoRow, 'id_sede' | 'nombre_completo' | 'cargo' | 'correo' | 'estado'>>,
  ): Promise<boolean> {
    const r = await query(
      this.pool,
      `UPDATE empleados SET
         id_sede = COALESCE($2, id_sede),
         nombre_completo = COALESCE($3, nombre_completo),
         cargo = COALESCE($4, cargo),
         correo = COALESCE($5, correo),
         estado = COALESCE($6, estado)
       WHERE id_empleado = $1`,
      [id, d.id_sede ?? null, d.nombre_completo ?? null, d.cargo ?? null, d.correo ?? null, d.estado ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
