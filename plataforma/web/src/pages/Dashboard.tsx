// Tablero (BFF /api/bff/dashboard): KPI del último periodo con datos, ventas mensuales, ventas por sede,
// alertas de reabastecimiento y pedidos pendientes más antiguos. Si una parte falla, el resto se muestra.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCOP, formatDate, formatNumber } from '@empresa/shared/format';
import { Card, Skeleton, StatusBadge } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { mensajeError } from '@/lib/inventario';
import { etiquetaPeriodo, type Dashboard as Datos } from '@/lib/reportes';
import { numeroPedido } from '@/lib/ventas';

const compacto = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });
const ejeCOP = (v: number) => `$${compacto.format(v)}`;

function Kpi({
  titulo,
  valor,
  detalle,
  to,
}: {
  titulo: string;
  valor: string | null;
  detalle?: React.ReactNode;
  to?: string;
}) {
  const cuerpo = (
    <Card className="h-full p-4 transition-shadow hover:shadow-md">
      <div className="text-[12.5px] text-fg-muted">{titulo}</div>
      <div className="mt-1 text-[22px] font-semibold tabular-nums tracking-tight">
        {valor ?? <span className="text-fg-subtle">No disponible</span>}
      </div>
      {detalle ? <div className="mt-1 text-[12.5px] text-fg-muted">{detalle}</div> : null}
    </Card>
  );
  return to ? (
    <Link to={to} className="block h-full">
      {cuerpo}
    </Link>
  ) : (
    cuerpo
  );
}

function Variacion({ pct }: { pct: string | null }) {
  if (pct === null) return <span>Sin periodo anterior</span>;
  const n = Number(pct);
  const Icono = n > 0 ? ArrowUpRight : n < 0 ? ArrowDownRight : Minus;
  return (
    <span className={n > 0 ? 'text-success' : n < 0 ? 'text-danger' : undefined}>
      <Icono className="mr-0.5 inline size-3.5" aria-hidden />
      {n > 0 ? '+' : ''}
      {pct.replace('.', ',')} % frente al mes anterior
    </span>
  );
}

function TooltipCaja({
  active,
  payload,
  label,
  fmt,
}: {
  active?: boolean;
  payload?: { value: number; payload: Record<string, unknown> }[];
  label?: string;
  fmt: (p: Record<string, unknown>, label?: string) => React.ReactNode;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px] shadow-md">
      {fmt(payload[0]!.payload, label)}
    </div>
  );
}

export function Dashboard() {
  const q = useQuery({
    queryKey: ['bff', 'dashboard'],
    queryFn: ({ signal }) => api<Datos>('/bff/dashboard', { signal }),
    staleTime: 60_000,
  });

  if (q.isError)
    return (
      <div
        role="alert"
        className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
      >
        {mensajeError(q.error, 'No se pudo cargar el tablero.')}
      </div>
    );
  if (!q.data)
    return (
      <div className="space-y-4" aria-busy>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );

  const d = q.data;
  const k = d.kpis;
  const serie = (d.ventas_mensuales ?? []).map((m) => ({
    ...m,
    etiqueta: etiquetaPeriodo(m.periodo),
    valor: Number(m.total_vendido),
  }));
  const sedes = (d.ventas_por_sede ?? []).map((s) => ({ ...s, valor: Number(s.total_vendido) }));

  return (
    <div className="space-y-5">
      {d.parcial.length > 0 ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          Algunos datos no están disponibles en este momento ({d.parcial.join(', ')}). El resto del tablero
          está al día.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          titulo={
            k.ventas_periodo ? `Ventas de ${etiquetaPeriodo(k.ventas_periodo.periodo)}` : 'Ventas del periodo'
          }
          valor={k.ventas_periodo ? formatCOP(k.ventas_periodo.total_vendido) : null}
          detalle={k.ventas_periodo ? <Variacion pct={k.ventas_periodo.variacion_pct} /> : undefined}
          to="/reportes/vistas?reporte=ventas-mensuales"
        />
        <Kpi
          titulo="Pedidos pendientes"
          valor={k.pedidos_pendientes === null ? null : formatNumber(k.pedidos_pendientes)}
          detalle="Pendientes o confirmados sin despachar"
          to="/reportes/vistas?reporte=pedidos-pendientes"
        />
        <Kpi
          titulo="Cartera por cobrar"
          valor={k.cartera_pendiente === null ? null : formatCOP(k.cartera_pendiente)}
          detalle="Saldo de pedidos sin pagar"
          to="/reportes/vistas?reporte=saldos-pendientes"
        />
        <Kpi
          titulo="Productos en alerta"
          valor={k.productos_en_alerta === null ? null : formatNumber(k.productos_en_alerta)}
          detalle="Agotados o bajo el mínimo"
          to="/reportes/vistas?reporte=alertas-reabastecimiento"
        />
        <Kpi
          titulo="Transferencias en tránsito"
          valor={
            k.transferencias_en_transito === null
              ? null
              : formatNumber(k.transferencias_en_transito.transferencias)
          }
          detalle={
            k.transferencias_en_transito
              ? `${formatNumber(k.transferencias_en_transito.unidades)} unidades en camino`
              : undefined
          }
          to="/reportes/vistas?reporte=transferencias-en-transito"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-4 xl:col-span-2">
          <h2 className="text-[14px] font-medium">Ventas mensuales (todas las sedes)</h2>
          <p className="text-[12.5px] text-fg-muted">
            Pedidos confirmados, despachados o entregados, hasta la fecha de corte.
          </p>
          <div className="mt-3 h-64" role="img" aria-label="Línea de ventas mensuales">
            {serie.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={serie} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="etiqueta"
                    tickLine={false}
                    axisLine={false}
                    fontSize={12}
                    stroke="var(--fg-muted)"
                  />
                  <YAxis
                    tickFormatter={ejeCOP}
                    tickLine={false}
                    axisLine={false}
                    fontSize={12}
                    width={64}
                    stroke="var(--fg-muted)"
                  />
                  <Tooltip
                    cursor={{ stroke: 'var(--border-strong)' }}
                    content={
                      <TooltipCaja
                        fmt={(p) => (
                          <>
                            <div className="font-medium">{p.etiqueta as string}</div>
                            <div className="tabular-nums">{formatCOP(p.total_vendido as string)}</div>
                            <div className="text-fg-muted">
                              {formatNumber(p.total_pedidos as number)} pedidos
                              {p.variacion_pct !== null
                                ? ` · ${String(p.variacion_pct).replace('.', ',')} %`
                                : ''}
                            </div>
                          </>
                        )}
                      />
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="valor"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    dot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <SinDatos />
            )}
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="text-[14px] font-medium">
            Ventas por sede{d.periodo ? ` · ${etiquetaPeriodo(d.periodo)}` : ''}
          </h2>
          <p className="text-[12.5px] text-fg-muted">Último mes con ventas registradas.</p>
          <div className="mt-3 h-64" role="img" aria-label="Barras de ventas por sede">
            {sedes.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sedes} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid horizontal={false} stroke="var(--border)" />
                  <XAxis
                    type="number"
                    tickFormatter={ejeCOP}
                    tickLine={false}
                    axisLine={false}
                    fontSize={12}
                    stroke="var(--fg-muted)"
                  />
                  <YAxis
                    type="category"
                    dataKey="sede"
                    tickLine={false}
                    axisLine={false}
                    fontSize={12}
                    width={110}
                    stroke="var(--fg-muted)"
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--neutral-soft)' }}
                    content={
                      <TooltipCaja
                        fmt={(p) => (
                          <>
                            <div className="font-medium">{p.sede as string}</div>
                            <div className="tabular-nums">{formatCOP(p.total_vendido as string)}</div>
                            <div className="text-fg-muted">
                              {formatNumber(p.total_pedidos as number)} pedidos
                            </div>
                          </>
                        )}
                      />
                    }
                  />
                  <Bar
                    dataKey="valor"
                    fill="var(--accent)"
                    radius={[0, 4, 4, 0]}
                    barSize={18}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <SinDatos />
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <Encabezado
            titulo="Alertas de reabastecimiento"
            to="/reportes/vistas?reporte=alertas-reabastecimiento"
          />
          {d.alertas === null ? (
            <NoDisponible />
          ) : (
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Producto</th>
                  <th className="px-4 py-2 font-medium">Almacén</th>
                  <th className="px-4 py-2 text-right font-medium">Existencia / mínimo</th>
                  <th className="px-4 py-2 font-medium">Nivel</th>
                </tr>
              </thead>
              <tbody>
                {d.alertas.map((a) => (
                  <tr key={`${a.almacen_nombre}-${a.sku}`} className="border-t border-border">
                    <td className="px-4 py-2">
                      <div className="font-mono text-[12px] text-fg-muted">{a.sku}</div>
                      {a.producto_nombre}
                    </td>
                    <td className="px-4 py-2">{a.almacen_nombre}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatNumber(a.existencia_actual)} / {formatNumber(a.stock_minimo)}
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge estado={a.nivel_alerta} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card className="overflow-hidden">
          <Encabezado
            titulo="Pedidos pendientes más antiguos"
            to="/reportes/vistas?reporte=pedidos-pendientes"
          />
          {d.pedidos_antiguos === null ? (
            <NoDisponible />
          ) : (
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Pedido</th>
                  <th className="px-4 py-2 font-medium">Cliente</th>
                  <th className="px-4 py-2 text-right font-medium">Total</th>
                  <th className="px-4 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {d.pedidos_antiguos.map((p) => (
                  <tr key={`${p.id_sede}-${p.id_pedido}`} className="border-t border-border">
                    <td className="px-4 py-2">
                      <div className="font-mono text-[12.5px]">{numeroPedido(p)}</div>
                      <div className="text-[12px] text-fg-muted">
                        {p.sede_nombre} · {formatDate(p.fecha_pedido)}
                      </div>
                    </td>
                    <td className="px-4 py-2">{p.cliente_nombre}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatCOP(p.total_registrado)}</td>
                    <td className="px-4 py-2">
                      <StatusBadge estado={p.estado} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Encabezado({ titulo, to }: { titulo: string; to: string }) {
  return (
    <div className="flex items-center justify-between px-4 pt-4 pb-2">
      <h2 className="text-[14px] font-medium">{titulo}</h2>
      <Link to={to} className="text-[12.5px] text-accent hover:underline">
        Ver todo
      </Link>
    </div>
  );
}

const SinDatos = () => (
  <div className="grid h-full place-items-center text-[13px] text-fg-subtle">
    Sin datos hasta la fecha de corte.
  </div>
);
const NoDisponible = () => (
  <div className="px-4 pb-4 text-[13px] text-fg-subtle">No disponible en este momento.</div>
);
