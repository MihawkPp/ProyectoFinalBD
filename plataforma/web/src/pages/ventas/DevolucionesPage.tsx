// Devoluciones: listado por estado y sede; aprobar (entrada al inventario) o rechazar las solicitadas.
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { MATRIZ, puede } from '@empresa/shared/permissions';
import { formatDate, formatDateTime, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Skeleton, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSedes } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { mensajeError } from '@/lib/inventario';
import { CONDICIONES, ESTADOS_DEVOLUCION, clavePedido, numeroPedido, type Devolucion } from '@/lib/ventas';

export function DevolucionesPage() {
  const { usuario } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, 'ventas', 'escribir');
  const global = !!usuario && MATRIZ.ventas[usuario.rol].alcance === 'global';
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: '-id_devolucion' });
  const sedes = useSedes();

  const lista = useQuery({
    queryKey: ['ventas', 'devoluciones', apiQuery],
    queryFn: ({ signal }) => api<Page<Devolucion>>(`/ventas/devoluciones?${apiQuery}`, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<Devolucion>[] = [
    {
      id: 'id',
      header: 'N.º',
      sortKey: 'id_devolucion',
      enableHiding: false,
      cell: ({ row }) => <span className="font-mono text-[12.5px]">DEV-{row.original.id_devolucion}</span>,
    },
    {
      id: 'fecha',
      header: 'Solicitada',
      sortKey: 'fecha_solicitud',
      cell: ({ row }) => formatDate(row.original.fecha_solicitud),
    },
    {
      id: 'pedido',
      header: 'Pedido',
      sortKey: 'id_pedido',
      cell: ({ row: { original: d } }) => (
        <div>
          <div className="font-mono text-[12.5px]">{numeroPedido(d)}</div>
          {global ? <div className="text-[12px] text-fg-muted">{d.sede}</div> : null}
        </div>
      ),
    },
    {
      id: 'motivo',
      header: 'Motivo',
      cell: ({ row }) => <span className="line-clamp-1">{row.original.motivo}</span>,
    },
    {
      id: 'unidades',
      header: 'Unidades',
      align: 'right',
      cell: ({ row }) => <span className="tabular-nums">{formatNumber(row.original.unidades)}</span>,
    },
    {
      id: 'estado',
      header: 'Estado',
      sortKey: 'estado',
      cell: ({ row }) => <StatusBadge estado={row.original.estado} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Devoluciones</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Se solicitan desde un pedido entregado. Al aprobarlas, lo nuevo vuelve al almacén del pedido y lo
          averiado o incompleto entra al almacén de devoluciones.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="search">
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
          value={state.filtros.estado ?? ''}
          onChange={(e) => update({ estado: e.target.value })}
          aria-label="Estado"
          className="w-44"
        >
          <option value="">Estado: todos</option>
          {ESTADOS_DEVOLUCION.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </Select>
      </div>
      {lista.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {mensajeError(lista.error, 'No se pudieron cargar las devoluciones.')}
        </div>
      ) : null}
      <DataTable
        id="devoluciones"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(r.id_devolucion)}
        rowKey={(r) => r.id_devolucion}
        selectedKey={ver}
      />
      <DetalleDevolucion
        id={ver}
        escribir={escribir}
        onClose={() => setVer(null)}
        onChange={() => void qc.invalidateQueries({ queryKey: ['ventas'] })}
      />
    </div>
  );
}

function DetalleDevolucion({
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
  const [accion, setAccion] = useState<'aprobar' | 'rechazar' | null>(null);
  const detalle = useQuery({
    queryKey: ['ventas', 'devolucion', id],
    queryFn: ({ signal }) => api<Devolucion>(`/ventas/devoluciones/${id}`, { signal }),
    enabled: !!id,
  });
  const d = detalle.data;
  const mut = useMutation({
    mutationFn: (a: 'aprobar' | 'rechazar') =>
      api<Devolucion>(`/ventas/devoluciones/${id}/${a}`, { method: 'POST', body: {} }),
    onSuccess: (r) => {
      toast.success(
        r.estado === 'APROBADA'
          ? `DEV-${r.id_devolucion} aprobada: ${formatNumber(r.unidades)} unidades entraron al inventario`
          : `DEV-${r.id_devolucion} rechazada`,
      );
      setAccion(null);
      onChange();
    },
    onError: (e) => {
      toast.error(mensajeError(e), { duration: 10_000 });
      setAccion(null);
      onChange();
    },
  });

  return (
    <>
      <Sheet
        open={!!id}
        onOpenChange={(x) => !x && onClose()}
        title={d ? `Devolución DEV-${d.id_devolucion}` : 'Cargando…'}
        description={d ? `Pedido ${numeroPedido(d)} · ${formatDate(d.fecha_solicitud)}` : undefined}
        footer={
          d && escribir && d.estado === 'SOLICITADA' ? (
            <>
              <Button
                variant="secondary"
                onClick={() => setAccion('rechazar')}
                disabled={!!d.aprobacion_pendiente}
              >
                <X /> Rechazar
              </Button>
              <Button onClick={() => setAccion('aprobar')}>
                <Check /> {d.aprobacion_pendiente ? 'Reintentar aprobación' : 'Aprobar'}
              </Button>
            </>
          ) : undefined
        }
      >
        {detalle.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : detalle.isError ? (
          <p className="text-sm text-danger">{mensajeError(detalle.error, 'No se pudo cargar.')}</p>
        ) : d ? (
          <div className="space-y-5 text-sm">
            {d.aprobacion_pendiente ? (
              <div
                role="status"
                className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning"
              >
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <div className="font-medium">Aprobación en proceso con inventarios</div>
                  Enviada el {formatDateTime(d.aprobacion_pendiente.desde)}. Se completa sola cuando
                  inventarios responda.
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-[minmax(0,8rem)_1fr] gap-x-4 gap-y-2.5">
              <dt className="text-fg-muted">Estado</dt>
              <dd>
                <StatusBadge estado={d.estado} />
              </dd>
              <dt className="text-fg-muted">Pedido</dt>
              <dd>
                <Link className="text-accent hover:underline" to={`/ventas/pedidos?ver=${clavePedido(d)}`}>
                  {numeroPedido(d)}
                </Link>
                {d.sede ? <span className="text-fg-muted"> · {d.sede}</span> : null}
              </dd>
              <dt className="text-fg-muted">Motivo</dt>
              <dd>{d.motivo}</dd>
            </dl>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {d.lineas.map((l) => (
                <li key={l.id_producto} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-mono text-[12px] text-fg-muted">{l.sku}</span> {l.producto}
                    <span className="block text-[12px] text-fg-muted">
                      {CONDICIONES.find((c) => c.value === l.condicion_producto)?.label} ·{' '}
                      {CONDICIONES.find((c) => c.value === l.condicion_producto)?.ayuda.toLowerCase()}
                    </span>
                  </span>
                  <span className="tabular-nums">{formatNumber(l.cantidad)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Sheet>
      <Dialog
        open={!!accion}
        onOpenChange={(o) => !o && setAccion(null)}
        title={accion === 'aprobar' ? '¿Aprobar la devolución?' : '¿Rechazar la devolución?'}
        description={
          accion === 'aprobar'
            ? 'Las unidades entran al inventario según su condición. No se puede deshacer.'
            : 'La devolución queda rechazada y sus unidades se pueden volver a solicitar. No se puede deshacer.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setAccion(null)}>
              Volver
            </Button>
            <Button
              variant={accion === 'rechazar' ? 'danger' : 'primary'}
              loading={mut.isPending}
              onClick={() => accion && mut.mutate(accion)}
            >
              {accion === 'aprobar' ? 'Aprobar' : 'Rechazar'}
            </Button>
          </>
        }
      >
        {d ? (
          <p className="text-sm">
            DEV-{d.id_devolucion} · {numeroPedido(d)} · {formatNumber(d.unidades)} unidades
          </p>
        ) : null}
      </Dialog>
    </>
  );
}
