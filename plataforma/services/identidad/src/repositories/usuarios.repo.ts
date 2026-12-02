// SQL de usuarios y empleados. password_hash nunca se selecciona hacia la aplicación:
// solo se compara dentro de la base con crypt().
import { Where, likePattern, orderBy, type DbPool, type Queryable, query } from '@empresa/shared';
import type { Rol } from '@empresa/shared';

export interface LoginRow {
  id_usuario: number;
  id_empleado: number;
  nombre_usuario: string;
  rol: Rol;
  estado: string;
  estado_empleado: string;
  id_sede: number;
  nombre_completo: string;
  password_ok: boolean;
}

export interface UsuarioRow {
  id_usuario: number;
  id_empleado: number;
  nombre_usuario: string;
  rol: Rol;
  estado: string;
  fecha_creacion: string;
  id_sede: number;
  nombre_completo: string;
  cargo: string;
  correo: string;
  estado_empleado: string;
}

const USUARIO_COLS = `u.id_usuario, u.id_empleado, u.nombre_usuario, u.rol, u.estado, u.fecha_creacion,
  e.id_sede, e.nombre_completo, e.cargo, e.correo, e.estado AS estado_empleado`;

// Hash bcrypt fijo para igualar tiempos cuando el usuario no existe (coste 6, como la siembra).
const DUMMY_HASH = '$2a$06$yckDnsoWdfsREod9XkmySOUfLyiDe01zDCvy0LgkjRlTvF5rcRVr.';

export class UsuariosRepository {
  constructor(private readonly pool: DbPool) {}

  async findForLogin(nombreUsuario: string, password: string): Promise<LoginRow | null> {
    const r = await query<LoginRow>(
      this.pool,
      `SELECT u.id_usuario, u.id_empleado, u.nombre_usuario, u.rol, u.estado,
              e.estado AS estado_empleado, e.id_sede, e.nombre_completo,
              (u.password_hash = crypt($2, u.password_hash)) AS password_ok
         FROM usuarios u JOIN empleados e ON e.id_empleado = u.id_empleado
        WHERE u.nombre_usuario = $1`,
      [nombreUsuario, password],
    );
    return r.rows[0] ?? null;
  }

  async dummyCrypt(password: string): Promise<void> {
    await query(this.pool, `SELECT crypt($1, $2) = $2 AS ok`, [password, DUMMY_HASH]);
  }

  async checkPassword(idUsuario: number, password: string, db: Queryable = this.pool): Promise<boolean> {
    const r = await db.query<{ ok: boolean }>(
      `SELECT (password_hash = crypt($2, password_hash)) AS ok FROM usuarios WHERE id_usuario = $1`,
      [idUsuario, password],
    );
    return r.rows[0]?.ok === true;
  }

  async setPassword(idUsuario: number, password: string, db: Queryable = this.pool): Promise<void> {
    await db.query(
      `UPDATE usuarios SET password_hash = crypt($2, gen_salt('bf', 10)) WHERE id_usuario = $1`,
      [idUsuario, password],
    );
  }

  async findById(idUsuario: number, db: Queryable = this.pool): Promise<UsuarioRow | null> {
    const r = await db.query<UsuarioRow>(
      `SELECT ${USUARIO_COLS} FROM usuarios u JOIN empleados e ON e.id_empleado = u.id_empleado WHERE u.id_usuario = $1`,
      [idUsuario],
    );
    return r.rows[0] ?? null;
  }

  async list(f: {
    q?: string;
    rol?: string;
    estado?: string;
    id_sede?: number;
    page: number;
    pageSize: number;
    sort?: string;
  }): Promise<{ rows: UsuarioRow[]; total: number }> {
    const w = new Where()
      .addIf(f.rol, (n) => `u.rol = $${n}`)
      .addIf(f.estado, (n) => `u.estado = $${n}`)
      .addIf(f.id_sede, (n) => `e.id_sede = $${n}`);
    if (f.q)
      w.add(
        (n) => `(u.nombre_usuario ILIKE $${n} OR e.nombre_completo ILIKE $${n} OR e.correo ILIKE $${n})`,
        likePattern(f.q),
      );
    const order = orderBy(f.sort, {
      columns: {
        id_usuario: 'u.id_usuario',
        nombre_usuario: 'u.nombre_usuario',
        rol: 'u.rol',
        estado: 'u.estado',
        nombre: 'e.nombre_completo',
        id_sede: 'e.id_sede',
        fecha_creacion: 'u.fecha_creacion',
      },
      default: 'id_usuario',
      tieBreaker: 'u.id_usuario ASC',
    });
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<UsuarioRow>(
        this.pool,
        `SELECT ${USUARIO_COLS} FROM usuarios u JOIN empleados e ON e.id_empleado = u.id_empleado ${w.sql} ${order} ${lo.sql}`,
        lo.values,
      ),
      query<{ n: number }>(
        this.pool,
        `SELECT count(*)::int AS n FROM usuarios u JOIN empleados e ON e.id_empleado = u.id_empleado ${w.sql}`,
        w.values,
      ),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  async create(
    d: { id_empleado: number; nombre_usuario: string; password: string; rol: Rol },
    db: Queryable = this.pool,
  ): Promise<number> {
    const r = await db.query<{ id_usuario: number }>(
      `INSERT INTO usuarios (id_empleado, nombre_usuario, password_hash, rol)
       VALUES ($1, $2, crypt($3, gen_salt('bf', 10)), $4) RETURNING id_usuario`,
      [d.id_empleado, d.nombre_usuario, d.password, d.rol],
    );
    return r.rows[0]!.id_usuario;
  }

  async update(
    idUsuario: number,
    d: { rol?: Rol; estado?: string },
    db: Queryable = this.pool,
  ): Promise<boolean> {
    const r = await db.query(
      `UPDATE usuarios SET rol = COALESCE($2, rol), estado = COALESCE($3, estado) WHERE id_usuario = $1`,
      [idUsuario, d.rol ?? null, d.estado ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
