// Laboratorio SQL: las 20 consultas fijas de db/07. Se ve el SQL resaltado, se ejecuta en una transacción
// de solo lectura en el servidor (nunca se envía SQL desde aquí) y se muestra el resultado con su interpretación.
import { Fragment, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Play, Timer } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { mensajeError } from '@/lib/inventario';
import { cn } from '@/lib/utils';
import { formatCelda, type ConsultaResumen, type Ejecucion } from '@/lib/reportes';

const PALABRAS = new Set(
  (
    'select from where and or not in exists group by order having limit offset join left right inner outer full on as with ' +
    'union all intersect except distinct case when then else end is null like ilike between over partition ' +
    'rank dense_rank row_number sum count avg min max coalesce nullif round cast desc asc lag lead filter interval date ' +
    'extract to_char date_trunc current_date true false lateral using recursive'
  ).split(' '),
);

/** Resaltado mínimo de SQL (sin dependencias): comentarios, cadenas, números y palabras clave. */
export function resaltar(sql: string) {
  const re = /(--[^\n]*)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+|.)/g;
  const out: React.ReactNode[] = [];
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(sql))) {
    const [t, com, str, num, word] = m;
    if (com)
      out.push(
        <span key={i++} className="text-fg-subtle italic">
          {t}
        </span>,
      );
    else if (str)
      out.push(
        <span key={i++} className="text-success">
          {t}
        </span>,
      );
    else if (num)
      out.push(
        <span key={i++} className="text-warning">
          {t}
        </span>,
      );
    else if (word && PALABRAS.has(word.toLowerCase()))
      out.push(
        <span key={i++} className="font-semibold text-accent">
          {t}
        </span>,
      );
    else out.push(<Fragment key={i++}>{t}</Fragment>);
  }
  return out;
}

export function LaboratorioPage() {
  const [params, setParams] = useSearchParams();
  const n = Math.min(20, Math.max(1, Number(params.get('q')) || 1));
  const [resultado, setResultado] = useState<Ejecucion | null>(null);

  const lista = useQuery({
    queryKey: ['reportes', 'consultas'],
    queryFn: ({ signal }) =>
      api<{ fecha_corte: string; data: ConsultaResumen[] }>('/reportes/consultas', { signal }),
    staleTime: Infinity,
  });
  const detalle = useQuery({
    queryKey: ['reportes', 'consulta', n],
    queryFn: ({ signal }) => api<Ejecucion>(`/reportes/consultas/${n}`, { signal }),
    staleTime: Infinity,
  });
  const ejecutar = useMutation({
    mutationFn: () => api<Ejecucion>(`/reportes/consultas/${n}/ejecutar`, { method: 'POST' }),
    onSuccess: setResultado,
  });
  const res = resultado?.n === n ? resultado : null;
  const elegir = (x: number) => {
    setParams({ q: String(x) }, { replace: true });
    ejecutar.reset();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Laboratorio SQL</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Las 20 consultas del proyecto, tal como están en el script. Se ejecutan en el servidor en modo de
          solo lectura con un límite de 15 segundos.
          {lista.data ? ` Fecha de corte de los datos: ${formatDate(lista.data.fecha_corte)}.` : ''}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="max-h-[70vh] overflow-auto p-1.5">
          <nav aria-label="Consultas">
            <ol>
              {(lista.data?.data ?? []).map((c) => (
                <li key={c.n}>
                  <button
                    type="button"
                    onClick={() => elegir(c.n)}
                    aria-current={c.n === n ? 'true' : undefined}
                    className={cn(
                      'flex w-full gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-surface-2',
                      c.n === n && 'bg-accent-soft text-accent',
                    )}
                  >
                    <span className="w-8 shrink-0 font-mono text-[12px] text-fg-subtle">
                      Q{String(c.n).padStart(2, '0')}
                    </span>
                    <span className="min-w-0">{c.titulo}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </Card>

        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono text-[12px] text-fg-subtle">Q{String(n).padStart(2, '0')}</div>
                <h2 className="text-[16px] font-medium">{detalle.data?.titulo ?? '…'}</h2>
              </div>
              <Button onClick={() => ejecutar.mutate()} disabled={ejecutar.isPending || !detalle.data}>
                <Play className="size-4" aria-hidden /> {ejecutar.isPending ? 'Ejecutando…' : 'Ejecutar'}
              </Button>
            </div>
            <pre className="mt-3 max-h-80 overflow-auto rounded-md border border-border bg-surface-2 p-3 font-mono text-[12.5px] leading-relaxed">
              <code>{detalle.data ? resaltar(detalle.data.sql) : null}</code>
            </pre>
          </Card>

          {ejecutar.isError ? (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              {mensajeError(ejecutar.error, 'La consulta no se pudo ejecutar.')}
            </div>
          ) : null}

          {res?.resultados.map((r) => (
            <Card key={r.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
                <h3 className="text-[14px] font-medium">
                  {res.resultados.length > 1 ? `${r.id}: ${r.titulo}` : 'Resultado'}
                </h3>
                <span className="flex items-center gap-2 text-[12.5px] text-fg-muted">
                  {formatNumber(r.total_filas)} filas
                  {r.truncado ? <Badge tono="warning">se muestran 500</Badge> : null}
                  <Timer className="size-3.5" aria-hidden /> {formatNumber(r.duracion_ms)} ms
                </span>
              </div>
              <div className="max-h-[28rem] overflow-auto">
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-surface text-left text-[12px] text-fg-muted">
                    <tr>
                      {r.columnas.map((c) => (
                        <th
                          key={c}
                          className={cn(
                            'px-4 py-2 font-medium whitespace-nowrap',
                            r.numericas.includes(c) && 'text-right',
                          )}
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.filas.map((f, i) => (
                      <tr key={i} className="border-t border-border">
                        {r.columnas.map((c) => {
                          const num = r.numericas.includes(c);
                          return (
                            <td
                              key={c}
                              className={cn(
                                'px-4 py-1.5 whitespace-nowrap',
                                num && 'text-right tabular-nums',
                              )}
                            >
                              {formatCelda(c, f[c], num)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}

          {detalle.data ? (
            <Card className="p-4">
              <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-medium">Interpretación</h3>
                {!detalle.data.revisado ? <Badge tono="neutral">borrador</Badge> : null}
              </div>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">
                {detalle.data.interpretacion}
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
