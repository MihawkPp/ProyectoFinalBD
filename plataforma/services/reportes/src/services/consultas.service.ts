// Laboratorio SQL: ejecuta solo las 20 consultas fijas de db/consultas (generadas desde db/07 por
// scripts/split-consultas.mjs). Nunca se acepta SQL del cliente: solo el número 1..20.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { notFound, withTransaction, type DbPool } from '@empresa/shared';

const manifestSchema = z.array(
  z.object({
    n: z.number().int().min(1).max(20),
    archivo: z.string().regex(/^Q\d{2}\.sql$/),
    titulo: z.string(),
    partes: z.array(z.object({ id: z.string(), titulo: z.string() })).optional(),
    interpretacion: z.string(),
    revisado: z.boolean(),
  }),
);

export interface Parte {
  id: string;
  titulo: string;
  sql: string;
}

export interface ConsultaFija {
  n: number;
  titulo: string;
  interpretacion: string;
  revisado: boolean;
  sql: string;
  partes: Parte[];
}

/** Máximo de filas que se devuelven por parte (el resto se cuenta, no se envía). */
export const MAX_FILAS = 500;

const ENCABEZADO = /^--\s*(Q\d{2}[a-z]?):\s*(.*)$/;

/** Divide el archivo por sus encabezados `-- Qnn[x]: título`; sin encabezados es una sola parte. */
export function dividirPartes(sql: string, n: number, titulo: string): Parte[] {
  const partes: Parte[] = [];
  let actual: Parte | null = null;
  for (const linea of sql.split(/\r?\n/)) {
    const m = ENCABEZADO.exec(linea.trim());
    if (m) {
      if (actual) partes.push(actual);
      actual = { id: m[1]!, titulo: m[2]!.trim(), sql: '' };
      continue;
    }
    actual ??= { id: `Q${String(n).padStart(2, '0')}`, titulo, sql: '' };
    actual.sql += linea + '\n';
  }
  if (actual) partes.push(actual);
  return partes
    .map((p) => ({ ...p, sql: p.sql.trim().replace(/;\s*$/, '') }))
    .filter((p) => p.sql.replace(/--.*$/gm, '').trim().length > 0);
}

export function cargarConsultas(dir: string): ConsultaFija[] {
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')));
  return manifest
    .map((m) => {
      const sql = readFileSync(resolve(dir, m.archivo), 'utf8');
      const partes = dividirPartes(sql, m.n, m.titulo);
      if (partes.some((p) => p.sql.includes(';')))
        throw new Error(`${m.archivo}: cada parte debe tener una sola sentencia`);
      return {
        n: m.n,
        titulo: m.titulo,
        interpretacion: m.interpretacion,
        revisado: m.revisado,
        sql: sql.trim(),
        partes,
      };
    })
    .sort((a, b) => a.n - b.n);
}

// OIDs numéricos de PostgreSQL: int2, int4, int8, float4, float8, numeric.
const OID_NUMERICOS = new Set([21, 23, 20, 700, 701, 1700]);

export class ConsultasService {
  private readonly porNumero: Map<number, ConsultaFija>;

  constructor(
    private readonly pool: DbPool,
    consultas: ConsultaFija[],
    private readonly opts: { fechaCorte: string; statementTimeout: string },
  ) {
    this.porNumero = new Map(consultas.map((c) => [c.n, c]));
  }

  listar() {
    return {
      fecha_corte: this.opts.fechaCorte,
      data: [...this.porNumero.values()].map((c) => ({
        n: c.n,
        titulo: c.titulo,
        partes: c.partes.map((p) => ({ id: p.id, titulo: p.titulo })),
        revisado: c.revisado,
      })),
    };
  }

  detalle(n: number) {
    const c = this.porNumero.get(n);
    if (!c) throw notFound('La consulta no existe.');
    return { ...c, fecha_corte: this.opts.fechaCorte };
  }

  async ejecutar(n: number) {
    const c = this.detalle(n);
    const resultados = [];
    // Una transacción de solo lectura por parte: una parte lenta no deja sin resultado a la otra.
    for (const p of c.partes) {
      const inicio = performance.now();
      const r = await withTransaction(this.pool, (client) => client.query(p.sql), {
        readOnly: true,
        statementTimeout: this.opts.statementTimeout,
      });
      resultados.push({
        id: p.id,
        titulo: p.titulo,
        columnas: r.fields.map((f) => f.name),
        numericas: r.fields.filter((f) => OID_NUMERICOS.has(f.dataTypeID)).map((f) => f.name),
        filas: r.rows.slice(0, MAX_FILAS),
        total_filas: r.rows.length,
        truncado: r.rows.length > MAX_FILAS,
        duracion_ms: Math.round(performance.now() - inicio),
      });
    }
    return {
      n: c.n,
      titulo: c.titulo,
      sql: c.sql,
      interpretacion: c.interpretacion,
      revisado: c.revisado,
      fecha_corte: c.fecha_corte,
      resultados,
    };
  }
}
