// Órdenes de compra: listado con filtros, detalle con progreso de recepción, recepciones parciales,
// cancelación y el asistente de nueva orden.
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Ban, Clock, PackageCheck, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { puede } from '@empresa/shared/permissions';
import { formatCOP, formatDate, formatDateTime, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Input, Skeleton, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAlmacenes, type Proveedor } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { mensajeError } from '@/lib/inventario';
import { ESTADOS_ORDEN, type Orden, type OrdenDetalle } from '@/lib/compras';
import { cn } from '@/lib/utils';
import { NuevaOrden } from './NuevaOrden';
import { RecepcionDialog } from './RecepcionDialog';

export function Progreso({ valor, className }: { valor: number; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div
        className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={valor}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progreso de recepción"
      >
        <div
          className={cn('h-full rounded-full', valor >= 100 ? 'bg-success' : 'bg-accent')}
          style={{ width: `${Math.min(100, valor)}%` }}
        />
      </div>
      <span className="w-9 text-right text-[12px] tabular-nums text-fg-muted">{valor}%</span>
    </div>
  );
}

export function useProveedores() {
  return useQuery({
    queryKey: ['catalogo', 'lista', 'proveedores?sort=razon_social'],
    queryFn: () => api<Page<Proveedor>>('/catalogo/proveedores?sort=razon_social&pageSize=200'),
    staleTime: 5 * 60_000,
    select: (p) => p.data,
  });
}

export function OrdenesPage() {
  const { usuario } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, 'compras', 'escribir');
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: '-id_orden_compra' });
  const [buscar, setBuscar] = useState(state.q);
  const [nueva, setNueva] = useState(false);
  const proveedores = useProveedores();
  const almacenes = useAlmacenes();

  useEffect(() => setBuscar(state.q), [state.q]);
  useEffect(() => {
    const t = setTimeout(() => buscar !== state.q && update({ q: buscar }), 350);
    return () => clearTimeout(t);
  }, [buscar, state.q, update]);

  const lista = useQuery({
    queryKey: ['compras', 'lista', apiQuery],
    queryFn: ({ signal }) => api<Page<Orden>>(`/compras/ordenes?${apiQuery}`, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<Orden>[] = [
    {
      id: 'id',
      header: 'N.º',
      sortKey: 'id_orden_compra',
      enableHiding: false,
      cell: ({ row }) => <span className="font-mono text-[12.5px]">OC-{row.original.id_orden_compra}</span>,
    },
    {
      id: 'proveedor',
      header: 'Proveedor',
      sortKey: 'id_proveedor',
      enableHiding: false,
      cell: ({ row }) => <span className="font-medium">{row.original.proveedor}</span>,
    },
    {
      id: 'destino',
      header: 'Destino',
      cell: ({ row: { original: o } }) => (
        <div>
          <div>{o.almacen_destino}</div>
          <div className="text-[12px] text-fg-muted">{o.sede_destino}</div>
        </div>
      ),
    },
    {
      id: 'fecha',
      header: 'Fecha',
      sortKey: 'fecha_orden',
      hidden: true,
      cell: ({ row }) => formatDate(row.original.fecha_orden),
    },
    {
      id: 'estimada',
      header: 'Entrega estimada',
      sortKey: 'fecha_estimada',
      cell: ({ row: { original: o } }) => (
        <span className="inline-flex items-center gap-1.5">
          {formatDate(o.fecha_estimada)}
          {o.vencida ? <Badge tono="danger">Vencida</Badge> : null}
        </span>
      ),
    },
    {
      id: 'total',
      header: 'Total',
      sortKey: 'total',
      align: 'right',
      cell: ({ row }) => <span className="tabular-nums">{formatCOP(row.original.total)}</span>,
    },
    {
      id: 'progreso',
      header: 'Recibido',
      cell: ({ row: { original: o } }) => (o.estado === 'CANCELADA' ? '—' : <Progreso valor={o.progreso} />),
    },
    {
      id: 'estado',
      header: 'Estado',
      sortKey: 'estado',
      cell: ({ row }) => <StatusBadge estado={row.original.estado} />,
    },
  ];

  const hayFiltros = state.q || Object.keys(state.filtros).length > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Órdenes de compra</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Pedidos a proveedores. Cada recepción suma la mercancía al inventario del almacén destino.
          </p>
        </div>
        {escribir ? (
          <Button onClick={() => setNueva(true)}>
            <Plus /> Nueva orden
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <Input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="N.º de orden o proveedor"
            aria-label="Buscar por número de orden o proveedor"
            className="pl-9"
          />
        </div>
        <Select
          value={state.filtros.abiertas ? 'abiertas' : (state.filtros.estado ?? '')}
          onChange={(e) =>
            update(
              e.target.value === 'abiertas'
                ? { abiertas: 'true', estado: '' }
                : { estado: e.target.value, abiertas: '' },
            )
          }
          aria-label="Estado"
          className="w-48"
        >
          <option value="">Estado: todos</option>
          <option value="abiertas">Abiertas (emitida o parcial)</option>
          {ESTADOS_ORDEN.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </Select>
        <Select
          value={state.filtros.id_proveedor ?? ''}
          onChange={(e) => update({ id_proveedor: e.target.value })}
          aria-label="Proveedor"
          className="w-52"
        >
          <option value="">Proveedor: todos</option>
          {(proveedores.data ?? []).map((p) => (
            <option key={p.id_proveedor} value={p.id_proveedor}>
              {p.razon_social}
            </option>
          ))}
        </Select>
        <Select
          value={state.filtros.id_almacen_destino ?? ''}
          onChange={(e) => update({ id_almacen_destino: e.target.value })}
          aria-label="Almacén destino"
          className="w-52"
        >
          <option value="">Destino: todos</option>
          {(almacenes.data ?? []).map((a) => (
            <option key={a.id_almacen} value={a.id_almacen}>
              {a.nombre}
            </option>
          ))}
        </Select>
        {hayFiltros ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setBuscar('');
              update(Object.fromEntries([['q', ''], ...Object.keys(state.filtros).map((k) => [k, ''])]));
            }}
          >
            <X /> Limpiar
          </Button>
        ) : null}
      </div>

      {lista.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {mensajeError(lista.error, 'No se pudieron cargar las órdenes.')}
        </div>
      ) : null}

      <DataTable
        id="ordenes"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(r.id_orden_compra)}
        rowKey={(r) => r.id_orden_compra}
        selectedKey={ver}
      />

      <DetalleOrden
        id={ver}
        escribir={escribir}
        onClose={() => setVer(null)}
        onChange={() => void qc.invalidateQueries({ queryKey: ['compras'] })}
      />

      <NuevaOrden
        open={nueva}
        onClose={() => setNueva(false)}
        onCreated={(o) => {
          setNueva(false);
          void qc.invalidateQueries({ queryKey: ['compras'] });
          setVer(o.id_orden_compra);
        }}
      />
    </div>
  );
}

function DetalleOrden({
  id,
  escribir,
  onClose,
  onChange,
}: {
  id: string | null;
  escribir: boolean;
  onClose: () => void;
  onChange: () => void;
}) {
  const [recibir, setRecibir] = useState(false);
  const [cancelar, setCancelar] = useState(false);
  const detalle = useQuery({
    queryKey: ['compras', 'detalle', id],
    queryFn: ({ signal }) => api<OrdenDetalle>(`/compras/ordenes/${id}`, { signal }),
    enabled: !!id,
  });
  const o = detalle.data;
  const abierta = o && (o.estado === 'EMITIDA' || o.estado === 'PARCIAL');

  const cancelarM = useMutation({
    mutationFn: () => api<OrdenDetalle>(`/compras/ordenes/${id}/cancelar`, { method: 'POST', body: {} }),
    onSuccess: (r) => {
      toast.success(`Orden OC-${r.id_orden_compra} cancelada`);
      setCancelar(false);
      onChange();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });

  const nombres = useMemo(() => new Map(o?.lineas.map((l) => [l.id_producto, l.sku]) ?? []), [o]);

  return (
    <>
      <Sheet
        open={!!id}
        onOpenChange={(x) => !x && onClose()}
        title={o ? `Orden OC-${o.id_orden_compra}` : 'Cargando…'}
        description={o ? `${o.proveedor} → ${o.almacen_destino}` : undefined}
        footer={
          o && escribir && abierta ? (
            <>
              {o.estado === 'EMITIDA' ? (
                <Button
                  variant="secondary"
                  onClick={() => setCancelar(true)}
                  disabled={!!o.recepcion_en_proceso}
                >
                  <Ban /> Cancelar orden
                </Button>
              ) : null}
              <Button onClick={() => setRecibir(true)}>
                <PackageCheck /> Registrar recepción
              </Button>
            </>
          ) : undefined
        }
      >
        {detalle.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : detalle.isError ? (
          <p className="text-sm text-danger">{mensajeError(detalle.error, 'No se pudo cargar.')}</p>
        ) : o ? (
          <div className="space-y-6">
            {o.recepcion_en_proceso ? (
              <div
                role="status"
                className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning"
              >
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <div className="font-medium">Recepción en proceso con inventarios</div>
                  Enviada el {formatDateTime(o.recepcion_en_proceso.desde)} (
                  {o.recepcion_en_proceso.items
                    .map((i) => `${nombres.get(i.id_producto) ?? i.id_producto}: ${i.cantidad}`)
                    .join(', ')}
                  ). Se confirma automáticamente cuando inventarios responda.
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-fg-muted">Estado</dt>
              <dd className="flex items-center gap-1.5">
                <StatusBadge estado={o.estado} />
                {o.vencida ? <Badge tono="danger">Entrega vencida</Badge> : null}
              </dd>
              <dt className="text-fg-muted">Proveedor</dt>
              <dd>{o.proveedor}</dd>
              <dt className="text-fg-muted">Destino</dt>
              <dd>
                {o.almacen_destino} · {o.sede_destino}
              </dd>
              <dt className="text-fg-muted">Fecha de la orden</dt>
              <dd>{formatDate(o.fecha_orden)}</dd>
              <dt className="text-fg-muted">Entrega estimada</dt>
              <dd>{formatDate(o.fecha_estimada)}</dd>
              <dt className="text-fg-muted">Emitida por</dt>
              <dd>{o.empleado ?? `Empleado ${o.id_empleado}`}</dd>
              <dt className="text-fg-muted">Total</dt>
              <dd className="font-semibold tabular-nums">{formatCOP(o.total)}</dd>
              {o.estado !== 'CANCELADA' ? (
                <>
                  <dt className="text-fg-muted">Recibido</dt>
                  <dd>
                    <Progreso valor={o.progreso} />
                    <span className="text-[12px] text-fg-muted">
                      {formatNumber(o.unidades_recibidas)} de {formatNumber(o.unidades_solicitadas)} unidades
                    </span>
                  </dd>
                </>
              ) : null}
            </dl>

            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Productos</h3>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-[12px] text-fg-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Producto</th>
                      <th className="px-3 py-2 text-right font-medium">Pedido</th>
                      <th className="px-3 py-2 text-right font-medium">Recibido</th>
                      <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {o.lineas.map((l) => (
                      <tr key={l.id_producto}>
                        <td className="px-3 py-2">
                          <div>{l.producto}</div>
                          <div className="text-[12px] text-fg-muted">
                            <span className="font-mono">{l.sku}</span> · {formatCOP(l.costo_unitario)} c/u
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(l.cantidad_solicitada)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(l.cantidad_recibida)}
                          {l.cantidad_pendiente > 0 && o.estado !== 'CANCELADA' ? (
                            <div className="text-[12px] text-warning">
                              faltan {formatNumber(l.cantidad_pendiente)}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCOP(l.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Recepciones ({o.recepciones.length})</h3>
              {o.recepciones.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[13px] text-fg-muted">
                  Todavía no se ha recibido mercancía.
                </p>
              ) : (
                <ol className="space-y-2">
                  {o.recepciones.map((r, i) => (
                    <li key={r.id_recepcion} className="rounded-lg border border-border px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          Recepción {i + 1} · {formatDate(r.fecha_recepcion)}
                        </span>
                        <StatusBadge estado={r.estado} />
                      </div>
                      <div className="mt-0.5 text-[12.5px] text-fg-muted">
                        {r.lineas.map((l) => `${l.sku}: ${formatNumber(l.cantidad_recibida)}`).join(' · ')}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        ) : null}
      </Sheet>

      <Dialog
        open={cancelar}
        onOpenChange={setCancelar}
        title="¿Cancelar la orden de compra?"
        description="Solo se cancela una orden sin recepciones. No se puede deshacer."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelar(false)}>
              Volver
            </Button>
            <Button variant="danger" loading={cancelarM.isPending} onClick={() => cancelarM.mutate()}>
              Cancelar orden
            </Button>
          </>
        }
      >
        <p className="flex items-center gap-2 text-sm">
          <AlertTriangle className="size-4 text-warning" aria-hidden />
          {o ? `OC-${o.id_orden_compra} · ${o.proveedor} · ${formatCOP(o.total)}` : null}
        </p>
      </Dialog>

      {o ? (
        <RecepcionDialog
          orden={o}
          open={recibir}
          onClose={() => setRecibir(false)}
          onDone={() => {
            setRecibir(false);
            onChange();
          }}
        />
      ) : null}
    </>
  );
}
