// Repositorio genérico para las tablas maestras de catálogo.
// Toda la configuración (columnas, filtros, orden) es fija en el código: la entrada del usuario
// solo llega como valores parametrizados ($1, $2…) o se valida contra estas listas blancas.
import { Where, likePattern, orderBy, query, type DbPool, type Queryable } from '@empresa/shared';

export interface TableSpec {
  /** Tabla real (para INSERT/UPDATE). */
  table: string;
  /** Columna PK simple (las tablas de catálogo con PK compuesta usan su propio repositorio). */
  pk: string;
  /** Lista de columnas del SELECT (con alias de tabla). */
  select: string;
  /** FROM con alias y joins de solo lectura. */
  from: string;
  /** Expresión calificada de la PK para filtros, p. ej. `p.id_producto`. */
  pkExpr: string;
  /** Filtros por igualdad: nombre del parámetro → expresión SQL. */
  filters: Record<string, string>;
  /** Columnas donde busca `q` (ILIKE). */
  search: string[];
  sort: { columns: Record<string, string>; default: string; tieBreaker: string };
  /** Columnas que se pueden insertar / actualizar (lista blanca). */
  insertable: readonly string[];
  updatable: readonly string[];
}

export interface ListFilter {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  [k: string]: unknown;
}

export class TableRepository<Row extends Record<string, unknown>> {
  constructor(
    protected readonly pool: DbPool,
    readonly spec: TableSpec,
  ) {}

  async findById(id: number, db: Queryable = this.pool): Promise<Row | null> {
    const r = await db.query<Row>(
      `SELECT ${this.spec.select} ${this.spec.from} WHERE ${this.spec.pkExpr} = $1`,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async findMany(ids: number[]): Promise<Row[]> {
    if (ids.length === 0) return [];
    const r = await query<Row>(
      this.pool,
      `SELECT ${this.spec.select} ${this.spec.from} WHERE ${this.spec.pkExpr} = ANY($1::int[]) ORDER BY ${this.spec.pkExpr}`,
      [ids],
    );
    return r.rows;
  }

  where(f: ListFilter): Where {
    const w = new Where();
    for (const [name, expr] of Object.entries(this.spec.filters)) {
      w.addIf(f[name], (n) => `${expr} = $${n}`);
    }
    if (f.q && this.spec.search.length) {
      w.add(
        (n) => '(' + this.spec.search.map((c) => `${c} ILIKE $${n}`).join(' OR ') + ')',
        likePattern(f.q),
      );
    }
    return w;
  }

  async list(f: ListFilter): Promise<{ rows: Row[]; total: number }> {
    const w = this.where(f);
    const order = orderBy(f.sort, this.spec.sort);
    const lo = w.limitOffset(f);
    const [rows, count] = await Promise.all([
      query<Row>(
        this.pool,
        `SELECT ${this.spec.select} ${this.spec.from} ${w.sql} ${order} ${lo.sql}`,
        lo.values,
      ),
      query<{ n: number }>(this.pool, `SELECT count(*)::int AS n ${this.spec.from} ${w.sql}`, w.values),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0 };
  }

  /** Sin paginar: para selectores pequeños (sedes, almacenes, categorías). */
  async all(f: { sort?: string; q?: string; [k: string]: unknown } = {}): Promise<Row[]> {
    const w = this.where({ ...f, page: 1, pageSize: 1 });
    const order = orderBy(f.sort, this.spec.sort);
    const r = await query<Row>(
      this.pool,
      `SELECT ${this.spec.select} ${this.spec.from} ${w.sql} ${order}`,
      w.values,
    );
    return r.rows;
  }

  async insert(data: Record<string, unknown>): Promise<number> {
    const cols = this.spec.insertable.filter((c) => data[c] !== undefined);
    const r = await query<{ id: number }>(
      this.pool,
      `INSERT INTO ${this.spec.table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING ${this.spec.pk} AS id`,
      cols.map((c) => data[c]),
    );
    return r.rows[0]!.id;
  }

  async update(id: number, data: Record<string, unknown>): Promise<boolean> {
    const cols = this.spec.updatable.filter((c) => data[c] !== undefined);
    if (cols.length === 0) return (await this.findById(id)) !== null;
    const r = await query(
      this.pool,
      `UPDATE ${this.spec.table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE ${this.spec.pk} = $1`,
      [id, ...cols.map((c) => data[c])],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
