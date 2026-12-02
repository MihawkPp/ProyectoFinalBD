// Paginación, orden y búsqueda con listas blancas: nunca se interpola entrada del usuario en SQL.
import { z } from 'zod';
import { badRequest } from './errors';

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  sort: z.string().max(60).optional(),
  q: z.string().trim().max(100).optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export interface SortSpec {
  /** nombre público → expresión SQL fija (columna calificada) */
  columns: Record<string, string>;
  /** p. ej. '-fecha_hora' */
  default: string;
  /** desempate estable para paginar, p. ej. 'a.id_auditoria DESC' */
  tieBreaker: string;
}

/** `sort=campo` o `sort=-campo` (descendente), hasta 3 campos separados por coma. Devuelve un ORDER BY seguro. */
export function orderBy(sort: string | undefined, spec: SortSpec): string {
  const raw = sort && sort.length > 0 ? sort : spec.default;
  const out: string[] = [];
  for (const p of raw.split(',').slice(0, 3)) {
    const desc = p.startsWith('-');
    const name = desc ? p.slice(1) : p;
    const col = Object.hasOwn(spec.columns, name) ? spec.columns[name] : undefined;
    if (!col) {
      throw badRequest(`No se puede ordenar por "${name}".`, [
        { campo: 'sort', mensaje: `Valores permitidos: ${Object.keys(spec.columns).join(', ')}` },
      ]);
    }
    out.push(`${col} ${desc ? 'DESC' : 'ASC'}`);
  }
  out.push(spec.tieBreaker);
  return 'ORDER BY ' + out.join(', ');
}

export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function pageOf<T>(rows: T[], total: number, p: { page: number; pageSize: number }): Page<T> {
  return {
    data: rows,
    page: p.page,
    pageSize: p.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / p.pageSize)),
  };
}

/** Escapa comodines de LIKE para usar `q` como texto literal (el valor va siempre como parámetro). */
export function likePattern(q: string): string {
  return '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

/** Acumula condiciones WHERE parametrizadas ($1, $2, …). */
export class Where {
  readonly clauses: string[] = [];
  readonly values: unknown[] = [];

  add(sql: (n: number) => string, value: unknown): this {
    this.values.push(value);
    this.clauses.push(sql(this.values.length));
    return this;
  }

  addIf(value: unknown, sql: (n: number) => string): this {
    return value === undefined || value === null || value === '' ? this : this.add(sql, value);
  }

  get sql(): string {
    return this.clauses.length ? 'WHERE ' + this.clauses.join(' AND ') : '';
  }

  /** Placeholders de LIMIT/OFFSET a continuación de los filtros. */
  limitOffset(p: { page: number; pageSize: number }): { sql: string; values: unknown[] } {
    const n = this.values.length;
    return {
      sql: `LIMIT $${n + 1} OFFSET $${n + 2}`,
      values: [...this.values, p.pageSize, (p.page - 1) * p.pageSize],
    };
  }
}
