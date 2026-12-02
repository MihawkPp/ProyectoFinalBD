// Vistas corporativas: selector de reporte, filtros de su lista blanca, tabla paginada, gráfico y CSV.
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCOP, formatDate, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Card, Input } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { DataTable, type Column } from '@/components/data/DataTable';
import { api, descargar } from '@/lib/api';
import { useSedes } from '@/lib/catalogo';
import { mensajeError } from '@/lib/inventario';
import { useTableState } from '@/lib/useTableState';
import {
  ETIQUETA_FILTRO,
  esDinero,
  formatCelda,
  tituloColumna,
  type PaginaReporte,
  type VistaInfo,
} from '@/lib/reportes';

type Fila = Record<string, unknown>;

/** Gráfico propio de cada vista: categoría (eje) y medida. Una sola serie, sin leyenda. */
const GRAFICO: Record<string, { etiqueta: (f: Fila) => string; medida: string; titulo: string }> = {
  'inventario-por-sede': {
    etiqueta: (f) => String(f.sku),
    medida: 'valor_inventario',
    titulo: 'Valor de inventario (página actual)',
  },
  'ventas-mensuales': {
    etiqueta: (f) => `${f.periodo} · ${f.sede_nombre}`,
    medida: 'total_vendido',
    titulo: 'Total vendido',
  },
  'saldos-pendientes': {
    etiqueta: (f) => `PV-${f.id_sede}-${f.id_pedido}`,
    medida: 'saldo_pendiente',
    titulo: 'Saldo pendiente',
  },
  'compras-pendientes': {
    etiqueta: (f) => `OC-${f.id_orden_compra} · ${f.producto_nombre}`,
    medida: 'cantidad_pendiente',
    titulo: 'Unidades por recibir',
  },
  'transferencias-en-transito': {
    etiqueta: (f) => `TR-${f.id_transferencia} · ${f.sku}`,
    medida: 'dias_en_transito',
    titulo: 'Días en tránsito',
  },
  'devoluciones-por-producto': {
    etiqueta: (f) => String(f.sku),
    medida: 'unidades_devueltas',
    titulo: 'Unidades devueltas',
  },
  corporativo: {
    etiqueta: (f) => String(f.sede_nombre),
    medida: 'total_facturado',
    titulo: 'Total facturado por sede',
  },
};

export function VistasPage() {
  const { state, update, apiQuery } = useTableState({ pageSize: 20 });
  const sedes = useSedes();
  const slug = state.filtros.reporte ?? 'corporativo';
  const [descargando, setDescargando] = useState(false);

  const catalogo = useQuery({
    queryKey: ['reportes', 'catalogo'],
    queryFn: ({ signal }) => api<{ fecha_corte: string; data: VistaInfo[] }>('/reportes', { signal }),
    staleTime: Infinity,
  });
  const vista = catalogo.data?.data.find((v) => v.slug === slug);

  // El parámetro `reporte` es de la página, no de la API.
  const qs = useMemo(() => {
    const p = new URLSearchParams(apiQuery);
    p.delete('reporte');
    return p.toString();
  }, [apiQuery]);

  const datos = useQuery({
    queryKey: ['reportes', slug, qs],
    queryFn: ({ signal }) => api<PaginaReporte>(`/reportes/${slug}?${qs}`, { signal }),
    enabled: !!vista,
    placeholderData: keepPreviousData,
  });

  const columns: Column<Fila>[] = useMemo(
    () =>
      (vista?.columnas ?? []).map((c) => {
        const num = vista!.numericas.includes(c);
        return {
          id: c,
          header: tituloColumna(c),
          sortKey: c,
          align: num ? 'right' : 'left',
          hidden:
            c.startsWith('id_') && c !== 'id_pedido' && c !== 'id_orden_compra' && c !== 'id_transferencia',
          cell: ({ row }) => {
            const v = row.original[c];
            if (/^fecha/.test(c) && typeof v === 'string') return formatDate(v);
            return <span className={num ? 'tabular-nums' : undefined}>{formatCelda(c, v, num)}</span>;
          },
        } satisfies Column<Fila>;
      }),
    [vista],
  );

  const exportar = async () => {
    setDescargando(true);
    try {
      const p = new URLSearchParams(qs);
      p.delete('page');
      p.delete('pageSize');
      p.set('format', 'csv');
      await descargar(`/reportes/${slug}?${p}`, `${slug}-${catalogo.data?.fecha_corte ?? ''}.csv`);
    } catch (e) {
      toast.error(mensajeError(e, 'No se pudo exportar el CSV.'));
    } finally {
      setDescargando(false);
    }
  };

  const g = GRAFICO[slug];
  const serie =
    g && datos.data
      ? datos.data.data
          .slice(0, 15)
          .map((f) => ({ etiqueta: g.etiqueta(f), valor: Number(f[g.medida]), crudo: f[g.medida] }))
      : [];
  const dinero = g ? esDinero(g.medida) : false;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Vistas corporativas</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {vista?.descripcion ?? 'Reportes de solo lectura sobre las cinco bases.'}
            {catalogo.data ? ` Fecha de corte: ${formatDate(catalogo.data.fecha_corte)}.` : ''}
          </p>
        </div>
        <Button variant="secondary" onClick={() => void exportar()} disabled={!vista || descargando}>
          <Download className="size-4" aria-hidden /> {descargando ? 'Exportando…' : 'Exportar CSV'}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="search">
        <Select
          value={slug}
          onChange={(e) => {
            // Cambiar de reporte limpia filtros y orden: cada vista tiene su propia lista blanca.
            const limpio: Record<string, undefined> = {};
            for (const k of Object.keys(state.filtros)) limpio[k] = undefined;
            update({ ...limpio, sort: undefined, q: undefined, reporte: e.target.value });
          }}
          aria-label="Reporte"
          className="w-64"
        >
          {(catalogo.data?.data ?? []).map((v) => (
            <option key={v.slug} value={v.slug}>
              {v.titulo}
            </option>
          ))}
        </Select>
        {vista?.busqueda ? (
          <Input
            type="search"
            placeholder="Buscar…"
            defaultValue={state.q}
            key={`q-${slug}`}
            onKeyDown={(e) => e.key === 'Enter' && update({ q: e.currentTarget.value })}
            onBlur={(e) => update({ q: e.currentTarget.value })}
            className="w-56"
            aria-label="Buscar"
          />
        ) : null}
        {Object.entries(vista?.filtros ?? {}).map(([k, f]) => {
          const etiqueta = ETIQUETA_FILTRO[k] ?? tituloColumna(k);
          if (k === 'id_sede')
            return (
              <Select
                key={k}
                value={state.filtros[k] ?? ''}
                onChange={(e) => update({ [k]: e.target.value })}
                aria-label={etiqueta}
                className="w-48"
              >
                <option value="">Sede: todas</option>
                {(sedes.data ?? []).map((s) => (
                  <option key={s.id_sede} value={s.id_sede}>
                    {s.nombre}
                  </option>
                ))}
              </Select>
            );
          if (f.valores)
            return (
              <Select
                key={k}
                value={state.filtros[k] ?? ''}
                onChange={(e) => update({ [k]: e.target.value })}
                aria-label={etiqueta}
                className="w-44"
              >
                <option value="">{etiqueta}: todos</option>
                {f.valores.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            );
          return (
            <label key={k} className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
              {etiqueta}
              <Input
                type={
                  f.tipo === 'fecha'
                    ? 'date'
                    : f.tipo === 'periodo'
                      ? 'month'
                      : f.tipo === 'int'
                        ? 'number'
                        : 'text'
                }
                min={f.tipo === 'int' ? 1 : undefined}
                defaultValue={state.filtros[k] ?? ''}
                key={`${slug}-${k}`}
                onBlur={(e) => update({ [k]: e.currentTarget.value })}
                onKeyDown={(e) => e.key === 'Enter' && update({ [k]: e.currentTarget.value })}
                className="w-36"
              />
            </label>
          );
        })}
      </div>

      {datos.isError || catalogo.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {mensajeError(datos.error ?? catalogo.error, 'No se pudo cargar el reporte.')}
        </div>
      ) : null}

      {g && serie.length > 0 ? (
        <Card className="p-4">
          <h2 className="text-[14px] font-medium">{g.titulo}</h2>
          <p className="text-[12.5px] text-fg-muted">
            Primeras {serie.length} filas de la página, en el orden de la tabla.
          </p>
          <div
            className="mt-3"
            style={{ height: Math.max(160, serie.length * 26) }}
            role="img"
            aria-label={g.titulo}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serie} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid horizontal={false} stroke="var(--border)" />
                <XAxis
                  type="number"
                  tickLine={false}
                  axisLine={false}
                  fontSize={12}
                  stroke="var(--fg-muted)"
                  tickFormatter={(v: number) =>
                    new Intl.NumberFormat('es-CO', { notation: 'compact' }).format(v)
                  }
                />
                <YAxis
                  type="category"
                  dataKey="etiqueta"
                  interval={0}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11.5}
                  width={190}
                  stroke="var(--fg-muted)"
                />
                <Tooltip
                  cursor={{ fill: 'var(--neutral-soft)' }}
                  content={({ active, payload }) =>
                    active && payload?.length ? (
                      <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px] shadow-md">
                        <div className="font-medium">
                          {(payload[0]!.payload as { etiqueta: string }).etiqueta}
                        </div>
                        <div className="tabular-nums">
                          {dinero
                            ? formatCOP((payload[0]!.payload as { crudo: string }).crudo)
                            : formatNumber(payload[0]!.value as number)}
                        </div>
                      </div>
                    ) : null
                  }
                />
                <Bar
                  dataKey="valor"
                  fill="var(--accent)"
                  radius={[0, 4, 4, 0]}
                  barSize={14}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      ) : null}

      <DataTable
        key={vista ? slug : 'cargando'}
        id={`reporte-${slug}`}
        columns={columns}
        page={datos.data}
        loading={datos.isFetching || catalogo.isLoading}
        sort={state.sort ?? vista?.orden_defecto}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        rowKey={(r) => JSON.stringify(r)}
      />
    </div>
  );
}
