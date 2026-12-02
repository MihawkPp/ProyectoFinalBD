// Transferencias entre almacenes: listado, en tránsito, detalle con línea de tiempo y el ciclo
// SOLICITADA → DESPACHADA → RECIBIDA (o CANCELADA desde SOLICITADA).
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Ban, Check, PackageCheck, Plus, Search, Trash2, Truck, X } from 'lucide-react';
import { toast } from 'sonner';
import { MATRIZ, puede } from '@empresa/shared/permissions';
import { formatDate, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Card, FieldError, Input, Label, Skeleton, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth, type Usuario } from '@/lib/auth';
import { useAlmacenes, type Almacen, type Producto } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { cn } from '@/lib/utils';
import {
  ESTADOS_TRANSFERENCIA,
  mensajeError,
  type Existencia,
  type Transferencia,
  type TransferenciaConLineas,
} from '@/lib/inventario';

interface EnTransito {
  fecha_corte: string;
  data: {
    id_transferencia: number;
    almacen_origen: string | null;
    almacen_destino: string | null;
    fecha_despacho: string;
    sku: string | null;
    producto: string | null;
    cantidad_enviada: number;
    dias_hoy: number;
    dias_corte: number;
  }[];
}

/** Puede operar el lado indicado: escritura en inventarios y, si su alcance es la sede, que sea la suya. */
function puedeLado(u: Usuario | null, idSede: number | null) {
  if (!u || !puede(u.rol, 'inventarios', 'escribir')) return false;
  return MATRIZ.inventarios[u.rol].alcance === 'global' || idSede === u.id_sede;
}

const ruta = (
  t: Pick<Transferencia, 'almacen_origen' | 'almacen_destino' | 'sede_origen' | 'sede_destino'>,
) => (
  <span className="inline-flex flex-wrap items-center gap-1.5">
    <span>
      {t.almacen_origen} <span className="text-fg-muted">· {t.sede_origen}</span>
    </span>
    <ArrowRight className="size-3.5 text-fg-subtle" aria-label="hacia" />
    <span>
      {t.almacen_destino} <span className="text-fg-muted">· {t.sede_destino}</span>
    </span>
  </span>
);

export function TransferenciasPage() {
  const { usuario, sedeSeleccionada } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, 'inventarios', 'escribir');
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: '-id_transferencia' });
  const [nueva, setNueva] = useState(false);

  const qs = useMemo(() => {
    const p = new URLSearchParams(apiQuery);
    if (sedeSeleccionada !== null) p.set('id_sede', String(sedeSeleccionada));
    return p.toString();
  }, [apiQuery, sedeSeleccionada]);

  const lista = useQuery({
    queryKey: ['transferencias', 'lista', qs],
    queryFn: ({ signal }) => api<Page<Transferencia>>(`/inventarios/transferencias?${qs}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const transito = useQuery({
    queryKey: ['transferencias', 'en-transito'],
    queryFn: ({ signal }) => api<EnTransito>('/inventarios/transferencias/en-transito', { signal }),
  });

  const columns: Column<Transferencia>[] = [
    {
      id: 'id',
      header: 'N.º',
      sortKey: 'id_transferencia',
      enableHiding: false,
      cell: ({ row }) => <span className="font-mono text-[12.5px]">#{row.original.id_transferencia}</span>,
    },
    { id: 'ruta', header: 'Origen → destino', enableHiding: false, cell: ({ row }) => ruta(row.original) },
    {
      id: 'solicitud',
      header: 'Solicitud',
      sortKey: 'fecha_solicitud',
      cell: ({ row }) => formatDate(row.original.fecha_solicitud),
    },
    {
      id: 'despacho',
      header: 'Despacho',
      sortKey: 'fecha_despacho',
      cell: ({ row }) => formatDate(row.original.fecha_despacho),
    },
    { id: 'recepcion', header: 'Recepción', cell: ({ row }) => formatDate(row.original.fecha_recepcion) },
    {
      id: 'unidades',
      header: 'Unidades',
      align: 'right',
      cell: ({ row: { original: t } }) => (
        <span className="tabular-nums">
          {t.unidades_recibidas !== null ? `${formatNumber(t.unidades_recibidas)} / ` : ''}
          {formatNumber(t.unidades_enviadas)}
          <span className="text-fg-muted"> · {t.lineas} líneas</span>
        </span>
      ),
    },
    {
      id: 'estado',
      header: 'Estado',
      sortKey: 'estado',
      cell: ({ row: { original: t } }) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge estado={t.estado} />
          {t.con_diferencias ? <Badge tono="warning">Con diferencias</Badge> : null}
        </span>
      ),
    },
  ];

  const enTransito = useMemo(() => {
    const m = new Map<
      number,
      { id: number; ruta: string; despacho: string; dias: number; unidades: number }
    >();
    for (const r of transito.data?.data ?? []) {
      const x = m.get(r.id_transferencia) ?? {
        id: r.id_transferencia,
        ruta: `${r.almacen_origen} → ${r.almacen_destino}`,
        despacho: r.fecha_despacho,
        dias: r.dias_hoy,
        unidades: 0,
      };
      x.unidades += r.cantidad_enviada;
      m.set(r.id_transferencia, x);
    }
    return [...m.values()];
  }, [transito.data]);

  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: ['transferencias'] });
    void qc.invalidateQueries({ queryKey: ['inventarios'] });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Transferencias</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Movimiento de mercancía entre almacenes. El stock sale del origen al despachar y entra al destino
            al recibir.
          </p>
        </div>
        {escribir ? (
          <Button onClick={() => setNueva(true)}>
            <Plus /> Nueva transferencia
          </Button>
        ) : null}
      </div>

      {enTransito.length > 0 ? (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
            <Truck className="size-4 text-accent" aria-hidden /> En tránsito ({enTransito.length})
          </div>
          <ul className="flex flex-wrap gap-2">
            {enTransito.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setVer(t.id)}
                  className="rounded-lg border border-border px-3 py-1.5 text-left text-[12.5px] hover:bg-surface-2"
                >
                  <span className="font-mono">#{t.id}</span> · {t.ruta}
                  <span className="block text-fg-muted">
                    {formatNumber(t.unidades)} und · despachada {formatDate(t.despacho)} · {t.dias} días
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2" role="search">
        <Select
          value={state.filtros.estado ?? ''}
          onChange={(e) => update({ estado: e.target.value })}
          aria-label="Estado"
          className="w-44"
        >
          <option value="">Estado: todos</option>
          {ESTADOS_TRANSFERENCIA.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-[13px] text-fg-muted">
          Desde
          <Input
            type="date"
            className="w-40"
            value={state.filtros.desde ?? ''}
            onChange={(e) => update({ desde: e.target.value })}
          />
        </label>
        <label className="flex items-center gap-2 text-[13px] text-fg-muted">
          Hasta
          <Input
            type="date"
            className="w-40"
            value={state.filtros.hasta ?? ''}
            onChange={(e) => update({ hasta: e.target.value })}
          />
        </label>
        {Object.keys(state.filtros).length > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => update({ estado: '', desde: '', hasta: '' })}>
            <X /> Limpiar
          </Button>
        ) : null}
      </div>

      {lista.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {mensajeError(lista.error, 'No se pudieron cargar las transferencias.')}
        </div>
      ) : null}

      <DataTable
        id="transferencias"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(r.id_transferencia)}
        rowKey={(r) => r.id_transferencia}
        selectedKey={ver}
      />

      <DetalleTransferencia id={ver} onClose={() => setVer(null)} onChange={invalidar} />

      <NuevaTransferencia
        open={nueva}
        onClose={() => setNueva(false)}
        onCreated={(t) => {
          setNueva(false);
          invalidar();
          setVer(t.id_transferencia);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------- detalle
function Timeline({ t }: { t: TransferenciaConLineas }) {
  const pasos = [
    { label: 'Solicitada', fecha: t.fecha_solicitud, hecho: true },
    ...(t.estado === 'CANCELADA'
      ? [{ label: 'Cancelada', fecha: null, hecho: true, mal: true }]
      : [
          { label: 'Despachada', fecha: t.fecha_despacho, hecho: !!t.fecha_despacho },
          { label: 'Recibida', fecha: t.fecha_recepcion, hecho: !!t.fecha_recepcion },
        ]),
  ] as { label: string; fecha: string | null; hecho: boolean; mal?: boolean }[];
  return (
    <ol className="flex items-start" aria-label="Línea de tiempo">
      {pasos.map((p, i) => (
        <li key={p.label} className="flex flex-1 flex-col items-center text-center">
          <div className="flex w-full items-center">
            <div className={cn('h-px flex-1', i === 0 ? 'opacity-0' : p.hecho ? 'bg-accent' : 'bg-border')} />
            <div
              className={cn(
                'flex size-6 items-center justify-center rounded-full border text-[11px]',
                p.mal
                  ? 'border-danger bg-danger-soft text-danger'
                  : p.hecho
                    ? 'border-accent bg-accent text-accent-fg'
                    : 'border-border bg-surface text-fg-subtle',
              )}
            >
              {p.mal ? <X className="size-3.5" /> : p.hecho ? <Check className="size-3.5" /> : i + 1}
            </div>
            <div
              className={cn(
                'h-px flex-1',
                i === pasos.length - 1 ? 'opacity-0' : pasos[i + 1]?.hecho ? 'bg-accent' : 'bg-border',
              )}
            />
          </div>
          <div className="mt-1.5 text-[12.5px] font-medium">{p.label}</div>
          <div className="text-[12px] text-fg-muted">{p.fecha ? formatDate(p.fecha) : '—'}</div>
        </li>
      ))}
    </ol>
  );
}

function DetalleTransferencia({
  id,
  onClose,
  onChange,
}: {
  id: string | null;
  onClose: () => void;
  onChange: () => void;
}) {
  const { usuario } = useAuth();
  const [recibir, setRecibir] = useState(false);
  const [cancelar, setCancelar] = useState(false);
  const detalle = useQuery({
    queryKey: ['transferencias', 'detalle', id],
    queryFn: ({ signal }) => api<TransferenciaConLineas>(`/inventarios/transferencias/${id}`, { signal }),
    enabled: !!id,
  });
  const t = detalle.data;

  const accion = useMutation({
    mutationFn: (a: 'despachar' | 'cancelar') =>
      api<TransferenciaConLineas>(`/inventarios/transferencias/${id}/${a}`, { method: 'POST', body: {} }),
    onSuccess: (r, a) => {
      toast.success(
        a === 'despachar' ? `Transferencia #${r.id_transferencia} despachada` : 'Transferencia cancelada',
      );
      setCancelar(false);
      onChange();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });

  const origen = puedeLado(usuario, t?.id_sede_origen ?? null);
  const destino = puedeLado(usuario, t?.id_sede_destino ?? null);

  return (
    <>
      <Sheet
        open={!!id}
        onOpenChange={(o) => !o && onClose()}
        title={t ? `Transferencia #${t.id_transferencia}` : 'Cargando…'}
        description={t ? `${t.almacen_origen} → ${t.almacen_destino}` : undefined}
        footer={
          t && t.estado === 'SOLICITADA' && (origen || destino) ? (
            <>
              <Button variant="secondary" onClick={() => setCancelar(true)}>
                <Ban /> Cancelar
              </Button>
              {origen ? (
                <Button loading={accion.isPending} onClick={() => accion.mutate('despachar')}>
                  <Truck /> Despachar
                </Button>
              ) : null}
            </>
          ) : t && t.estado === 'DESPACHADA' && destino ? (
            <Button onClick={() => setRecibir(true)}>
              <PackageCheck /> Registrar recepción
            </Button>
          ) : undefined
        }
      >
        {detalle.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : detalle.isError ? (
          <p className="text-sm text-danger">{mensajeError(detalle.error, 'No se pudo cargar.')}</p>
        ) : t ? (
          <div className="space-y-6">
            <Timeline t={t} />
            <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-fg-muted">Estado</dt>
              <dd className="flex items-center gap-1.5">
                <StatusBadge estado={t.estado} />
                {t.con_diferencias ? <Badge tono="warning">Con diferencias</Badge> : null}
              </dd>
              <dt className="text-fg-muted">Origen</dt>
              <dd>
                {t.almacen_origen} · {t.sede_origen}
              </dd>
              <dt className="text-fg-muted">Destino</dt>
              <dd>
                {t.almacen_destino} · {t.sede_destino}
              </dd>
              {t.dias_en_transito ? (
                <>
                  <dt className="text-fg-muted">En tránsito</dt>
                  <dd>
                    {t.dias_en_transito.hoy} {t.dias_en_transito.hoy === 1 ? 'día' : 'días'} hoy
                    {t.dias_en_transito.corte >= 0
                      ? ` · ${t.dias_en_transito.corte} al corte del ${formatDate(t.dias_en_transito.fecha_corte)}`
                      : ''}
                  </dd>
                </>
              ) : null}
            </dl>
            {t.estado === 'SOLICITADA' && !origen && destino ? (
              <p className="rounded-lg bg-info-soft px-3 py-2 text-[12.5px] text-info">
                El despacho lo registra la sede de origen ({t.sede_origen}).
              </p>
            ) : null}
            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Productos</h3>
              <div className="overflow-hidden rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-[12px] text-fg-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Producto</th>
                      <th className="px-3 py-2 text-right font-medium">Enviada</th>
                      <th className="px-3 py-2 text-right font-medium">Recibida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {t.lineas.map((l) => (
                      <tr key={l.id_producto}>
                        <td className="px-3 py-2">
                          <div>{l.producto}</div>
                          <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(l.cantidad_enviada)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(l.cantidad_recibida)}
                          {l.diferencia ? (
                            <div className="text-[12px] text-warning">{formatNumber(l.diferencia)}</div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}
      </Sheet>

      <Dialog
        open={cancelar}
        onOpenChange={setCancelar}
        title="¿Cancelar la transferencia?"
        description="Solo se puede cancelar antes del despacho. No mueve stock y no se puede deshacer."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelar(false)}>
              Volver
            </Button>
            <Button variant="danger" loading={accion.isPending} onClick={() => accion.mutate('cancelar')}>
              Cancelar transferencia
            </Button>
          </>
        }
      >
        <p className="text-sm">
          {t ? `#${t.id_transferencia}: ${t.almacen_origen} → ${t.almacen_destino}` : null}
        </p>
      </Dialog>

      {t ? (
        <RecibirDialog
          t={t}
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

function RecibirDialog({
  t,
  open,
  onClose,
  onDone,
}: {
  t: TransferenciaConLineas;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [cant, setCant] = useState<Record<number, string>>({});
  useEffect(() => {
    if (open) setCant(Object.fromEntries(t.lineas.map((l) => [l.id_producto, String(l.cantidad_enviada)])));
  }, [open, t]);

  const errores = t.lineas
    .map((l) => {
      const v = cant[l.id_producto] ?? '';
      const n = Number(v);
      if (v === '' || !Number.isInteger(n) || n < 0) return [l.id_producto, 'Entero ≥ 0'] as const;
      if (n > l.cantidad_enviada) return [l.id_producto, `Máximo ${l.cantidad_enviada}`] as const;
      return null;
    })
    .filter((x) => x !== null);
  const errMap = new Map(errores);
  const difs = t.lineas.filter((l) => Number(cant[l.id_producto]) !== l.cantidad_enviada).length;

  const enviar = useMutation({
    mutationFn: () =>
      api<TransferenciaConLineas>(`/inventarios/transferencias/${t.id_transferencia}/recibir`, {
        method: 'POST',
        body: {
          items: t.lineas.map((l) => ({
            id_producto: l.id_producto,
            cantidad_recibida: Number(cant[l.id_producto]),
          })),
        },
      }),
    onSuccess: (r) => {
      toast.success(
        r.con_diferencias
          ? 'Recepción registrada con diferencias'
          : `Transferencia #${r.id_transferencia} recibida`,
      );
      onDone();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      className="max-w-xl"
      title={`Recibir transferencia #${t.id_transferencia}`}
      description="Registre lo que llegó físicamente. Si llegó menos de lo enviado, la diferencia queda registrada."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={enviar.isPending} disabled={errores.length > 0} onClick={() => enviar.mutate()}>
            {difs ? `Recibir con ${difs} diferencia${difs > 1 ? 's' : ''}` : 'Recibir completa'}
          </Button>
        </>
      }
    >
      <table className="w-full text-sm">
        <thead className="text-left text-[12px] text-fg-muted">
          <tr>
            <th className="pb-2 font-medium">Producto</th>
            <th className="pb-2 text-right font-medium">Enviada</th>
            <th className="w-28 pb-2 pl-3 font-medium">Recibida</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {t.lineas.map((l) => {
            const err = errMap.get(l.id_producto);
            const n = Number(cant[l.id_producto]);
            return (
              <tr key={l.id_producto}>
                <td className="py-2">
                  <div>{l.producto}</div>
                  <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                </td>
                <td className="py-2 text-right tabular-nums">{formatNumber(l.cantidad_enviada)}</td>
                <td className="py-2 pl-3">
                  <Input
                    type="number"
                    min={0}
                    max={l.cantidad_enviada}
                    aria-label={`Recibida de ${l.sku}`}
                    value={cant[l.id_producto] ?? ''}
                    invalid={!!err}
                    onChange={(e) => setCant({ ...cant, [l.id_producto]: e.target.value })}
                  />
                  {err ? (
                    <FieldError>{err}</FieldError>
                  ) : n < l.cantidad_enviada ? (
                    <div className="text-[12px] text-warning">Faltan {l.cantidad_enviada - n}</div>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Dialog>
  );
}

// ---------------------------------------------------------------- nueva
interface Linea {
  id_producto: number;
  sku: string;
  nombre: string;
  cantidad: string;
}

function NuevaTransferencia({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (t: TransferenciaConLineas) => void;
}) {
  const { usuario } = useAuth();
  const almacenes = useAlmacenes();
  const [origen, setOrigen] = useState('');
  const [destino, setDestino] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [q, setQ] = useState('');
  const [qDeb, setQDeb] = useState('');
  const [enviado, setEnviado] = useState(false);

  useEffect(() => {
    if (open) {
      setOrigen('');
      setDestino('');
      setLineas([]);
      setQ('');
      setEnviado(false);
    }
  }, [open]);
  useEffect(() => {
    const t = setTimeout(() => setQDeb(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const activos = (almacenes.data ?? []).filter((a) => a.estado === 'ACTIVO');
  const porId = new Map<number, Almacen>(activos.map((a) => [a.id_almacen, a]));
  const alcanceSede = usuario && MATRIZ.inventarios[usuario.rol].alcance === 'sede' ? usuario.id_sede : null;
  const o = porId.get(Number(origen));
  const d = porId.get(Number(destino));

  // Existencias del origen (si el usuario puede verlas; INVENTARIO solo ve las de su sede).
  const stockOrigen = useQuery({
    queryKey: ['inventarios', 'origen', origen],
    queryFn: ({ signal }) =>
      api<Page<Existencia>>(`/inventarios/inventarios?id_almacen=${origen}&pageSize=200`, { signal }),
    enabled: open && !!origen && (alcanceSede === null || o?.id_sede === alcanceSede),
    select: (p) => new Map(p.data.map((r) => [r.id_producto, r.existencia_actual])),
  });
  const productos = useQuery({
    queryKey: ['catalogo', 'buscar-productos', qDeb],
    queryFn: ({ signal }) =>
      api<Page<Producto>>(`/catalogo/productos?q=${encodeURIComponent(qDeb)}&pageSize=8&sort=sku`, {
        signal,
      }),
    enabled: open && qDeb.length >= 2,
    select: (p) => p.data,
  });

  const stock = (id: number) => stockOrigen.data?.get(id);
  const errores: Record<string, string> = {};
  if (!o) errores.origen = 'Elija el almacén de origen';
  if (!d) errores.destino = 'Elija el almacén de destino';
  else if (o && o.id_almacen === d.id_almacen) errores.destino = 'Debe ser distinto del origen';
  if (alcanceSede !== null && o && d && o.id_sede !== alcanceSede && d.id_sede !== alcanceSede)
    errores.destino = 'El origen o el destino debe ser de su sede';
  if (lineas.length === 0) errores.lineas = 'Agregue al menos un producto';
  for (const l of lineas) {
    const n = Number(l.cantidad);
    if (!Number.isInteger(n) || n <= 0) errores[`l${l.id_producto}`] = 'Entero mayor que 0';
  }

  const crear = useMutation({
    mutationFn: () =>
      api<TransferenciaConLineas>('/inventarios/transferencias', {
        method: 'POST',
        body: {
          id_almacen_origen: Number(origen),
          id_almacen_destino: Number(destino),
          items: lineas.map((l) => ({ id_producto: l.id_producto, cantidad: Number(l.cantidad) })),
        },
      }),
    onSuccess: (t) => {
      toast.success(`Transferencia #${t.id_transferencia} solicitada`);
      onCreated(t);
    },
    onError: (e) => toast.error(mensajeError(e, 'No se pudo crear la transferencia.')),
  });

  const agregar = (p: Producto) => {
    if (!lineas.some((l) => l.id_producto === p.id_producto))
      setLineas([...lineas, { id_producto: p.id_producto, sku: p.sku, nombre: p.nombre, cantidad: '1' }]);
    setQ('');
  };
  const err = (k: string) => (enviado ? errores[k] : undefined);

  return (
    <Dialog
      open={open}
      onOpenChange={(x) => !x && onClose()}
      className="max-w-2xl"
      title="Nueva transferencia"
      description="Queda SOLICITADA. El stock se descuenta del origen cuando se despacha."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={crear.isPending}
            onClick={() => {
              setEnviado(true);
              if (Object.keys(errores).length === 0) crear.mutate();
            }}
          >
            Solicitar transferencia
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="origen">Origen</Label>
            <Select
              id="origen"
              value={origen}
              onChange={(e) => setOrigen(e.target.value)}
              invalid={!!err('origen')}
            >
              <option value="">Seleccione…</option>
              {activos.map((a) => (
                <option key={a.id_almacen} value={a.id_almacen}>
                  {a.nombre} · {a.sede}
                </option>
              ))}
            </Select>
            <FieldError>{err('origen')}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="destino">Destino</Label>
            <Select
              id="destino"
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
              invalid={!!err('destino')}
            >
              <option value="">Seleccione…</option>
              {activos
                .filter((a) => String(a.id_almacen) !== origen)
                .map((a) => (
                  <option key={a.id_almacen} value={a.id_almacen}>
                    {a.nombre} · {a.sede}
                  </option>
                ))}
            </Select>
            <FieldError>{err('destino')}</FieldError>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="buscar-producto">Productos</Label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <Input
              id="buscar-producto"
              className="pl-9"
              placeholder="Buscar por SKU o nombre (mín. 2 letras)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoComplete="off"
            />
            {qDeb.length >= 2 && q ? (
              <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-md">
                {productos.isLoading ? (
                  <li className="px-3 py-2 text-[13px] text-fg-muted">Buscando…</li>
                ) : (productos.data ?? []).length === 0 ? (
                  <li className="px-3 py-2 text-[13px] text-fg-muted">Sin resultados</li>
                ) : (
                  productos.data!.map((p) => (
                    <li key={p.id_producto}>
                      <button
                        type="button"
                        onClick={() => agregar(p)}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"
                      >
                        <span>
                          <span className="font-mono text-[12px] text-fg-muted">{p.sku}</span> {p.nombre}
                        </span>
                        {stock(p.id_producto) !== undefined ? (
                          <span className="text-[12px] text-fg-muted">
                            {formatNumber(stock(p.id_producto))} en origen
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            ) : null}
          </div>
          {lineas.length > 0 ? (
            <table className="w-full text-sm">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="py-1.5 font-medium">Producto</th>
                  <th className="py-1.5 text-right font-medium">En origen</th>
                  <th className="w-28 py-1.5 pl-3 font-medium">Cantidad</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lineas.map((l) => {
                  const s = stock(l.id_producto);
                  const excede = s !== undefined && Number(l.cantidad) > s;
                  return (
                    <tr key={l.id_producto}>
                      <td className="py-2">
                        <div>{l.nombre}</div>
                        <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                      </td>
                      <td className="py-2 text-right tabular-nums text-fg-muted">
                        {s === undefined ? '—' : formatNumber(s)}
                      </td>
                      <td className="py-2 pl-3">
                        <Input
                          type="number"
                          min={1}
                          aria-label={`Cantidad de ${l.sku}`}
                          value={l.cantidad}
                          invalid={!!err(`l${l.id_producto}`)}
                          onChange={(e) =>
                            setLineas(
                              lineas.map((x) =>
                                x.id_producto === l.id_producto ? { ...x, cantidad: e.target.value } : x,
                              ),
                            )
                          }
                        />
                        <FieldError>{err(`l${l.id_producto}`)}</FieldError>
                        {excede ? (
                          <div className="text-[12px] text-warning">Supera el stock actual</div>
                        ) : null}
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Quitar ${l.sku}`}
                          onClick={() => setLineas(lineas.filter((x) => x.id_producto !== l.id_producto))}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[13px] text-fg-muted">
              Busque y agregue los productos a transferir.
            </p>
          )}
          <FieldError>{err('lineas')}</FieldError>
          <p className="text-[12.5px] text-fg-muted">
            El stock se valida al despachar: puede solicitar aunque hoy no alcance.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
