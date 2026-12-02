import { Where, likePattern, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export const ACCIONES_AUDITORIA = ['LOGIN', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
export type AccionAuditoria = (typeof ACCIONES_AUDITORIA)[number];

export interface AuditoriaRow {
  id_auditoria: number;
  fecha_hora: string;
  accion: AccionAuditoria;
  objeto_consultado: string;
  id_usuario: number;
  nombre_usuario: string;
  rol: string;
}

export class AuditoriaRepository {
  constructor(private readonly pool: DbPool) {}

  async insert(
    idUsuario: number,
    accion: AccionAuditoria,
    objeto: string,
    db: Queryable = this.pool,
  ): Promise<number> {
    const r = await db.query<{ id_auditoria: number }>(
      `INSERT INTO auditoria_accesos (id_usuario, accion, objeto_consultado) VALUES ($1, $2, $3) RETURNING id_auditoria`,
      [idUsuario, accion, objeto.slice(0, 100)],
    );
    return r.rows[0]!.id_auditoria;
  }

  async list(f: {
    id_usuario?: number;
    usuario?: string;
    accion?: AccionAuditoria;
    objeto?: string;
    desde?: string;
    hasta?: string;
    page: number;
    pageSize: number;
    sort?: string;
  }) {
    const w = new Where()
      .addIf(f.id_usuario, (n) => `a.id_usuario = $${n}`)
      .addIf(f.accion, (n) => `a.accion = $${n}`)
      // Fechas de filtro en hora de Bogotá; fecha_hora es TIMESTAMP sin zona en UTC.
      .addIf(
        f.desde,
        (n) => `a.fecha_hora >= ($${n}::date::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE 'UTC'`,
      )
      .addIf(
        f.hasta,
        (n) =>
          `a.fecha_hora < (($${n}::date + 1)::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE 'UTC'`,
      );
    if (f.usuario) w.add((n) => `u.nombre_usuario ILIKE $${n}`, likePattern(f.usuario));
    if (f.objeto) w.add((n) => `a.objeto_consultado ILIKE $${n}`, likePattern(f.objeto));
    const order = orderBy(f.sort, {
      columns: {
        fecha_hora: 'a.fecha_hora',
        accion: 'a.accion',
        usuario: 'u.nombre_usuario',
        objeto: 'a.objeto_consultado',
        id_auditoria: 'a.id_auditoria',
      },
      default: '-fecha_hora',
      tieBreaker: 'a.id_auditoria DESC',
    });
    const from = `FROM auditoria_accesos a JOIN usuarios u ON u.id_usuario = a.id_usuario`;
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<AuditoriaRow>(
        this.pool,
        `SELECT a.id_auditoria, a.fecha_hora, a.accion, a.objeto_consultado, a.id_usuario, u.nombre_usuario, u.rol
         ${from} ${w.sql} ${order} ${lo.sql}`,
        lo.values,
      ),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n ${from} ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }
}
