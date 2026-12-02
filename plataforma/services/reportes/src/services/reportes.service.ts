// Lectura de las vistas de reportes: siempre en transacción READ ONLY con statement_timeout.
import { z } from 'zod';
import {
  Where,
  badRequest,
  likePattern,
  notFound,
  orderBy,
  pageOf,
  withTransaction,
  type DbPool,
} from '@empresa/shared';
import { VISTA_POR_SLUG, type Filtro, type Vista } from './vistas';

/** Máximo de filas de una exportación CSV (las vistas de la demo tienen menos de 1 000). */
export const MAX_CSV = 10_000;

const base = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  sort: z.string().max(80).optional(),
  q: z.string().trim().max(100).optional(),
  format: z.enum(['json', 'csv']).default('json'),
};

const esquemaFiltro = (f: Filtro) => {
  switch (f.tipo) {
    case 'int':
      return z.coerce.number().int().min(1).max(2_147_483_647);
    case 'periodo':
      return z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use el formato AAAA-MM');
    case 'fecha':
      return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use el formato AAAA-MM-DD');
    case 'texto':
      return f.valores ? z.enum(f.valores as [string, ...string[]]) : z.string().trim().min(1).max(100);
  }
};

/** Esquema de query string propio de cada vista: filtros desconocidos se rechazan (strict). */
export function esquemaVista(v: Vista) {
  const filtros = Object.fromEntries(
    Object.entries(v.filtros).map(([k, f]) => [k, esquemaFiltro(f).optional()]),
  );
  return z.object({ ...base, ...filtros }).strict();
}

const esquemas = new Map<string, ReturnType<typeof esquemaVista>>();

export interface Consulta {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  format: 'json' | 'csv';
  filtros: Record<string, string | number>;
}

export function parsearConsulta(v: Vista, raw: unknown): Consulta {
  let schema = esquemas.get(v.slug);
  if (!schema) esquemas.set(v.slug, (schema = esquemaVista(v)));
  const r = schema.safeParse(raw);
  if (!r.success) {
    throw badRequest(
      'Revise los filtros del reporte.',
      r.error.issues.map((i) => ({
        campo: i.path.join('.') || (i.code === 'unrecognized_keys' ? i.keys.join(', ') : 'query'),
        mensaje:
          i.code === 'unrecognized_keys'
            ? `Filtro no permitido. Use: ${Object.keys(v.filtros).join(', ') || '(ninguno)'}`
            : i.message,
      })),
    );
  }
  const { page, pageSize, sort, q, format, ...filtros } = r.data as Record<string, unknown>;
  return {
    page: page as number,
    pageSize: pageSize as number,
    sort: sort as string | undefined,
    q: q as string | undefined,
    format: format as 'json' | 'csv',
    filtros: Object.fromEntries(Object.entries(filtros).filter(([, x]) => x !== undefined)) as Record<
      string,
      string | number
    >,
  };
}

export class ReportesService {
  constructor(
    private readonly pool: DbPool,
    private readonly opts: { fechaCorte: string; statementTimeout: string },
  ) {}

  vista(slug: string): Vista {
    const v = VISTA_POR_SLUG.get(slug);
    if (!v) throw notFound('El reporte no existe.');
    return v;
  }

  private where(v: Vista, c: Consulta): Where {
    const w = new Where();
    for (const [k, valor] of Object.entries(c.filtros)) {
      const f = v.filtros[k]!; // la clave ya pasó por el esquema estricto
      w.add((n) => `${f.columna} ${f.op ?? '='} $${n}`, valor);
    }
    if (c.q && v.busqueda.length) {
      w.add(
        (n) => '(' + v.busqueda.map((col) => `${col}::text ILIKE $${n} ESCAPE '\\'`).join(' OR ') + ')',
        likePattern(c.q),
      );
    }
    return w;
  }

  async consultar(slug: string, raw: unknown) {
    const v = this.vista(slug);
    const c = parsearConsulta(v, raw);
    const w = this.where(v, c);
    const columnas = Object.fromEntries(v.columnas.map((col) => [col, col]));
    const order = orderBy(c.sort, { columns: columnas, default: v.ordenDefecto, tieBreaker: v.desempate });
    const select = `SELECT ${v.columnas.join(', ')} FROM ${v.vista} ${w.sql} ${order}`;

    return withTransaction(
      this.pool,
      async (client) => {
        if (c.format === 'csv') {
          const r = await client.query(`${select} LIMIT ${MAX_CSV + 1}`, w.values);
          return {
            tipo: 'csv' as const,
            vista: v,
            filas: r.rows.slice(0, MAX_CSV),
            truncado: r.rows.length > MAX_CSV,
          };
        }
        const lo = w.limitOffset(c);
        const [filas, total] = await Promise.all([
          client.query(`${select} ${lo.sql}`, lo.values),
          client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${v.vista} ${w.sql}`, w.values),
        ]);
        return {
          tipo: 'json' as const,
          cuerpo: {
            reporte: v.slug,
            titulo: v.titulo,
            fecha_corte: this.opts.fechaCorte,
            columnas: v.columnas,
            numericas: v.numericas,
            ...pageOf(filas.rows, total.rows[0]!.n, c),
          },
        };
      },
      { readOnly: true, statementTimeout: this.opts.statementTimeout },
    );
  }

  catalogo() {
    return {
      fecha_corte: this.opts.fechaCorte,
      data: [...VISTA_POR_SLUG.values()].map((v) => ({
        slug: v.slug,
        titulo: v.titulo,
        descripcion: v.descripcion,
        columnas: v.columnas,
        numericas: v.numericas,
        filtros: Object.fromEntries(
          Object.entries(v.filtros).map(([k, f]) => [k, { tipo: f.tipo, valores: f.valores ?? null }]),
        ),
        busqueda: v.busqueda.length > 0,
        orden_defecto: v.ordenDefecto,
      })),
    };
  }
}
