// Pedidos de venta: listado con filtros (sede, estado, saldo), detalle con línea de tiempo, pagos y saldo,
// transiciones (confirmar, despachar, entregar, anular), devoluciones y el asistente de nuevo pedido.
import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, Clock, CreditCard, PackageCheck, Plus, Search, Truck, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { MATRIZ, puede } from '@empresa/shared/permissions';
import { formatCOP, formatDate, formatDateTime, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Input, Skeleton, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSedes } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { mensajeError } from '@/lib/inventario';
import {
  ESTADOS_PEDIDO,
  FLUJO_PEDIDO,
  clavePedido,
  desdeClave,
  numeroPedido,
  type Pago,
  type Pedido,
  type PedidoDetalle,
} from '@/lib/ventas';
import { cn } from '@/lib/utils';
import { NuevoPedido } from './NuevoPedido';
import { PagoDialog } from './PagoDialog';
import { DevolucionDialog } from './DevolucionDialog';

export function PedidosPage() {
  const { usuario } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, 'ventas', 'escribir');
  const global = !!usuario && MATRIZ.ventas[usuario.rol].alcance === 'global';
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: '-fecha_pedido' });
  const [buscar, setBuscar] = useState(state.q);
  const [nuevo, setNuevo] = useState(false);
  const sedes = useSedes();

  useEffect(() => setBuscar(state.q), [state.q]);
  useEffect(() => {
    const t = setTimeout(() => buscar !== state.q && update({ q: buscar }), 350);
    return () => clearTimeout(t);
  }, [buscar, state.q, update]);

  const lista = useQuery({
    queryKey: ['ventas', 'lista', apiQuery],
    queryFn: ({ signal }) => api<Page<Pedido>>(`/ventas/pedidos?${apiQuery}`, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<Pedido>[] = [
    {
      id: 'id',
      header: 'N.º',
      sortKey: 'id_pedido',
      enableHiding: false,
      cell: ({ row }) => <span className="font-mono text-[12.5px]">{numeroPedido(row.original)}</span>,
    },
    {
      id: 'fecha',
      header: 'Fecha',
      sortKey: 'fecha_pedido',
      cell: ({ row }) => formatDate(row.original.fecha_pedido),
    },
    {
      id: 'cliente',
      header: 'Cliente',
      sortKey: 'id_cliente',
      enableHiding: false,
      cell: ({ row: { original: p } }) => (
        <div>
          <div className="font-medium">{p.cliente ?? `Cliente ${p.id_cliente}`}</div>
          <div className="text-[12px] text-fg-muted">{p.documento_cliente}</div>
        </div>
      ),
    },
    {
      id: 'sede',
      header: 'Sede · almacén',
      sortKey: 'id_sede',
      hidden: !global,
      cell: ({ row: { original: p } }) => (
        <div>
          <div>{p.sede}</div>
          <div className="text-[12px] text-fg-muted">{p.almacen}</div>
        </div>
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
      id: 'saldo',
      header: 'Saldo',
      align: 'right',
      cell: ({ row: { original: p } }) =>
        p.estado === 'ANULADO' ? (
          '—'
        ) : Number(p.saldo) > 0 ? (
          <span className="tabular-nums text-warning">{formatCOP(p.saldo)}</span>
        ) : (
          <Badge tono="success">Pagado</Badge>
        ),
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
          <h1 className="text-xl font-semibold tracking-tight">Pedidos</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Ventas a clientes. El despacho descuenta el inventario del almacén; los pagos se registran contra
            el saldo.
          </p>
        </div>
        {escribir ? (
          <Button onClick={() => setNuevo(true)}>
            <Plus /> Nuevo pedido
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
            placeholder="N.º de pedido, cliente o documento"
            aria-label="Buscar por número de pedido, cliente o documento"
            className="pl-9"
          />
        </div>
        {global ? (
          <Select
            value={state.filtros.id_sede ?? ''}
            onChange={(e) => update({ id_sede: e.target.value })}
            aria-label="Sede"
            className="w-48"
          >
            <option value="">Sede: todas</option>
            {(sedes.data ?? []).map((s) => (
              <option key={s.id_sede} value={s.id_sede}>
                {s.nombre}
              </option>
            ))}
          </Select>
        ) : null}
        <Select
          value={state.filtros.abiertos ? 'abiertos' : (state.filtros.estado ?? '')}
          onChange={(e) =>
            update(
              e.target.value === 'abiertos'
                ? { abiertos: 'true', estado: '' }
                : { estado: e.target.value, abiertos: '' },
            )
          }
          aria-label="Estado"
          className="w-52"
        >
          <option value="">Estado: todos</option>
          <option value="abiertos">Sin completar (hasta despachado)</option>
          {ESTADOS_PEDIDO.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </Select>
        <Select
          value={state.filtros.con_saldo ?? ''}
          onChange={(e) => update({ con_saldo: e.target.value })}
          aria-label="Saldo"
          className="w-44"
        >
          <option value="">Saldo: todos</option>
          <option value="true">Con saldo pendiente</option>
        </Select>
        <Input
          type="date"
          value={state.filtros.desde ?? ''}
          onChange={(e) => update({ desde: e.target.value })}
          aria-label="Desde"
          className="w-40"
        />
        <Input
          type="date"
          value={state.filtros.hasta ?? ''}
          onChange={(e) => update({ hasta: e.target.value })}
          aria-label="Hasta"
          className="w-40"
        />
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
          {mensajeError(lista.error, 'No se pudieron cargar los pedidos.')}
        </div>
      ) : null}

      <DataTable
        id="pedidos"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(clavePedido(r))}
        rowKey={clavePedido}
        selectedKey={ver}
      />

      <DetallePedido
        clave={ver}
        escribir={escribir}
        onClose={() => setVer(null)}
        onChange={() => void qc.invalidateQueries({ queryKey: ['ventas'] })}
      />

      <NuevoPedido
        open={nuevo}
        onClose={() => setNuevo(false)}
        onCreated={(p) => {
          setNuevo(false);
          void qc.invalidateQueries({ queryKey: ['ventas'] });
          setVer(clavePedido(p));
        }}
      />
    </div>
  );
}

type Accion = 'confirmar' | 'despachar' | 'entregar' | 'anular';
const ACCIONES: Record<Accion, { titulo: string; texto: string; ok: string; boton: string }> = {
  confirmar: {
    titulo: '¿Confirmar el pedido?',
    texto: 'El pedido queda listo para despachar. Se puede confirmar sin pago (venta a crédito).',
    ok: 'Pedido confirmado',
    boton: 'Confirmar pedido',
  },
  despachar: {
    titulo: '¿Despachar el pedido?',
    texto:
      'Se descuentan las unidades del inventario del almacén. Si no hay stock suficiente, el pedido no cambia.',
    ok: 'Pedido despachado: el inventario se actualizó',
    boton: 'Despachar',
  },
  entregar: {
    titulo: '¿Marcar como entregado?',
    texto: 'Indica que el cliente recibió la mercancía. Desde aquí se pueden registrar devoluciones.',
    ok: 'Pedido entregado',
    boton: 'Marcar entregado',
  },
  anular: {
    titulo: '¿Anular el pedido?',
    texto: 'Solo se anula un pedido pendiente o confirmado sin pagos confirmados. No se puede deshacer.',
    ok: 'Pedido anulado',
    boton: 'Anular pedido',
  },
};

function LineaTiempo({ estado }: { estado: PedidoDetalle['estado'] }) {
  if (estado === 'ANULADO')
    return (
      <p className="flex items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
        <Ban className="size-4" aria-hidden /> Pedido anulado
      </p>
    );
  const actual = FLUJO_PEDIDO.indexOf(estado);
  return (
    <ol className="flex items-center gap-1" aria-label="Estado del pedido">
      {FLUJO_PEDIDO.map((e, i) => (
        <li
          key={e}
          className="flex flex-1 items-center gap-1"
          aria-current={i === actual ? 'step' : undefined}
        >
          <span
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold',
              i < actual
                ? 'bg-success text-white'
                : i === actual
                  ? 'bg-accent text-accent-fg'
                  : 'bg-surface-2 text-fg-muted',
            )}
          >
            {i < actual ? <Check className="size-3.5" aria-hidden /> : i + 1}
          </span>
          <span className={cn('text-[12px]', i <= actual ? 'text-fg' : 'text-fg-muted')}>
            {ESTADOS_PEDIDO.find((x) => x.value === e)!.label}
          </span>
          {i < FLUJO_PEDIDO.length - 1 ? (
            <span className={cn('h-px flex-1', i < actual ? 'bg-success' : 'bg-border')} />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function DetallePedido({
  clave,
  escribir,
  onClose,
  onChange,
}: {
  clave: string | null;
  escribir: boolean;
  onClose: () => void;
  onChange: () => void;
}) {
  const ref = clave ? desdeClave(clave) : null;
  const [accion, setAccion] = useState<Accion | null>(null);
  const [pagar, setPagar] = useState(false);
  const [devolver, setDevolver] = useState(false);
  const qc = useQueryClient();
  const detalleKey = ['ventas', 'detalle', clave];
  const detalle = useQuery({
    queryKey: detalleKey,
    queryFn: ({ signal }) =>
      api<PedidoDetalle>(`/ventas/pedidos/${ref!.id_sede}/${ref!.id_pedido}`, { signal }),
    enabled: !!ref,
  });
  const p = detalle.data;
  const base = ref ? `/ventas/pedidos/${ref.id_sede}/${ref.id_pedido}` : '';

  const transicion = useMutation({
    mutationFn: (a: Accion) => api<PedidoDetalle>(`${base}/${a}`, { method: 'POST', body: {} }),
    onSuccess: (r, a) => {
      toast.success(ACCIONES[a].ok);
      qc.setQueryData(detalleKey, r);
      setAccion(null);
      onChange();
    },
    onError: (e) => {
      toast.error(mensajeError(e), { duration: 10_000 });
      setAccion(null);
      onChange();
    },
  });
  const resolverPago = useMutation({
    mutationFn: ({ pago, a }: { pago: Pago; a: 'confirmar' | 'rechazar' }) =>
      api<Pago>(`/ventas/pagos/${pago.id_sede}/${pago.id_pago}/${a}`, { method: 'POST', body: {} }),
    onSuccess: (r) => {
      toast.success(`Pago ${r.estado === 'CONFIRMADO' ? 'confirmado' : 'rechazado'}: ${formatCOP(r.valor)}`);
      onChange();
    },
    onError: (e) => toast.error(mensajeError(e), { duration: 10_000 }),
  });

  const disponibleParaPago = p
    ? Math.max(0, Number(p.total) - Number(p.pagado) - Number(p.pagos_pendientes))
    : 0;

  const footer =
    p && escribir ? (
      <>
        {p.estado === 'PENDIENTE' || p.estado === 'CONFIRMADO' ? (
          <Button
            variant="secondary"
            onClick={() => setAccion('anular')}
            disabled={Number(p.pagado) > 0 || !!p.despacho_pendiente}
            title={Number(p.pagado) > 0 ? 'Tiene pagos confirmados' : undefined}
          >
            <Ban /> Anular
          </Button>
        ) : null}
        {p.estado !== 'ANULADO' && disponibleParaPago > 0 ? (
          <Button variant="secondary" onClick={() => setPagar(true)}>
            <CreditCard /> Registrar pago
          </Button>
        ) : null}
        {p.estado === 'ENTREGADO' && p.lineas.some((l) => l.cantidad > l.devuelto) ? (
          <Button variant="secondary" onClick={() => setDevolver(true)}>
            <Undo2 /> Devolución
          </Button>
        ) : null}
        {p.estado === 'PENDIENTE' ? (
          <Button onClick={() => setAccion('confirmar')}>
            <Check /> Confirmar
          </Button>
        ) : p.estado === 'CONFIRMADO' ? (
          <Button onClick={() => setAccion('despachar')}>
            <Truck /> {p.despacho_pendiente ? 'Reintentar despacho' : 'Despachar'}
          </Button>
        ) : p.estado === 'DESPACHADO' ? (
          <Button onClick={() => setAccion('entregar')}>
            <PackageCheck /> Marcar entregado
          </Button>
        ) : null}
      </>
    ) : undefined;

  return (
    <>
      <Sheet
        open={!!ref}
        onOpenChange={(x) => !x && onClose()}
        title={p ? `Pedido ${numeroPedido(p)}` : 'Cargando…'}
        description={p ? `${p.cliente ?? `Cliente ${p.id_cliente}`} · ${p.almacen} (${p.sede})` : undefined}
        footer={footer}
      >
        {detalle.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : detalle.isError ? (
          <p className="text-sm text-danger">{mensajeError(detalle.error, 'No se pudo cargar.')}</p>
        ) : p ? (
          <div className="space-y-6">
            <LineaTiempo estado={p.estado} />
            {p.despacho_pendiente ? (
              <div
                role="status"
                className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning"
              >
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <div className="font-medium">Despacho en proceso con inventarios</div>
                  Enviado el {formatDateTime(p.despacho_pendiente.desde)}. Se confirma automáticamente cuando
                  inventarios responda, sin descontar dos veces.
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-fg-muted">Fecha</dt>
              <dd>{formatDate(p.fecha_pedido)}</dd>
              <dt className="text-fg-muted">Cliente</dt>
              <dd>
                {p.cliente} <span className="text-fg-muted">{p.documento_cliente}</span>
              </dd>
              <dt className="text-fg-muted">Vendedor</dt>
              <dd>{p.vendedor ?? `Empleado ${p.id_empleado}`}</dd>
              <dt className="text-fg-muted">Total</dt>
              <dd className="font-semibold tabular-nums">{formatCOP(p.total)}</dd>
              <dt className="text-fg-muted">Pagado</dt>
              <dd className="tabular-nums">
                {formatCOP(p.pagado)}
                {Number(p.pagos_pendientes) > 0 ? (
                  <span className="ml-2 text-[12px] text-fg-muted">
                    + {formatCOP(p.pagos_pendientes)} por confirmar
                  </span>
                ) : null}
              </dd>
              {p.estado !== 'ANULADO' ? (
                <>
                  <dt className="text-fg-muted">Saldo</dt>
                  <dd>
                    {Number(p.saldo) > 0 ? (
                      <span className="font-semibold tabular-nums text-warning">{formatCOP(p.saldo)}</span>
                    ) : (
                      <Badge tono="success">Pagado</Badge>
                    )}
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
                      <th className="px-3 py-2 text-right font-medium">Cant.</th>
                      <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {p.lineas.map((l) => (
                      <tr key={l.id_producto}>
                        <td className="px-3 py-2">
                          <div>{l.producto}</div>
                          <div className="text-[12px] text-fg-muted">
                            <span className="font-mono">{l.sku}</span> · {formatCOP(l.precio_unitario)} c/u
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(l.cantidad)}
                          {l.devuelto > 0 ? (
                            <div className="text-[12px] text-fg-muted">
                              devuelto {formatNumber(l.devuelto)}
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
              <h3 className="mb-2 text-[13px] font-semibold">Pagos ({p.pagos.length})</h3>
              {p.pagos.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[13px] text-fg-muted">
                  Sin pagos registrados.
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                  {p.pagos.map((g) => (
                    <li
                      key={g.id_pago}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div>
                        <span className="font-medium tabular-nums">{formatCOP(g.valor)}</span>
                        <span className="ml-2 text-[12px] text-fg-muted">
                          {g.medio_pago.charAt(0) + g.medio_pago.slice(1).toLowerCase()} ·{' '}
                          {formatDate(g.fecha_pago)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge estado={g.estado} />
                        {escribir && g.estado === 'PENDIENTE' ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={resolverPago.isPending}
                              onClick={() => resolverPago.mutate({ pago: g, a: 'rechazar' })}
                            >
                              Rechazar
                            </Button>
                            {p.estado !== 'ANULADO' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={resolverPago.isPending}
                                onClick={() => resolverPago.mutate({ pago: g, a: 'confirmar' })}
                              >
                                Confirmar
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {p.devoluciones.length > 0 ? (
              <section>
                <h3 className="mb-2 text-[13px] font-semibold">Devoluciones ({p.devoluciones.length})</h3>
                <ul className="space-y-2">
                  {p.devoluciones.map((d) => (
                    <li key={d.id_devolucion} className="rounded-lg border border-border px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          DEV-{d.id_devolucion} · {formatDate(d.fecha_solicitud)}
                        </span>
                        <StatusBadge estado={d.estado} />
                      </div>
                      <div className="mt-0.5 text-[12.5px] text-fg-muted">
                        {d.motivo} —{' '}
                        {d.lineas
                          .map((l) => `${l.sku}: ${l.cantidad} (${l.condicion_producto.toLowerCase()})`)
                          .join(' · ')}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      <Dialog
        open={!!accion}
        onOpenChange={(o) => !o && setAccion(null)}
        title={accion ? ACCIONES[accion].titulo : ''}
        description={accion ? ACCIONES[accion].texto : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAccion(null)}>
              Volver
            </Button>
            <Button
              variant={accion === 'anular' ? 'danger' : 'primary'}
              loading={transicion.isPending}
              onClick={() => accion && transicion.mutate(accion)}
            >
              {accion ? ACCIONES[accion].boton : ''}
            </Button>
          </>
        }
      >
        {p ? (
          <p className="text-sm">
            {numeroPedido(p)} · {p.cliente} · {formatCOP(p.total)} · {formatNumber(p.unidades)} unidades
          </p>
        ) : null}
      </Dialog>

      {p ? (
        <>
          <PagoDialog
            pedido={p}
            maximo={disponibleParaPago}
            open={pagar}
            onClose={() => setPagar(false)}
            onDone={() => {
              setPagar(false);
              onChange();
            }}
          />
          <DevolucionDialog
            pedido={p}
            open={devolver}
            onClose={() => setDevolver(false)}
            onDone={() => {
              setDevolver(false);
              onChange();
            }}
          />
        </>
      ) : null}
    </>
  );
}
