// Existencias por sede y almacén: resumen por sede, alertas de stock, filtros, kardex y ajustes de conteo.
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ClipboardEdit, PackageX, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { puede } from '@empresa/shared/permissions';
import { formatDateTime, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Card, FieldError, Input, Label, Skeleton } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAlmacenes, useCategorias } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { cn } from '@/lib/utils';
import {
  NIVEL_LABEL,
  mensajeError,
  type Existencia,
  type Movimiento,
  type Nivel,
  type ResumenSede,
} from '@/lib/inventario';

const NIVEL_TONO = { AGOTADO: 'danger', CRITICO: 'warning', OK: 'success' } as const;

export function NivelBadge({ nivel }: { nivel: Nivel }) {
  return (
    <Badge tono={NIVEL_TONO[nivel]}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {NIVEL_LABEL[nivel]}
    </Badge>
  );
}

/** Barra de nivel: la existencia frente al mínimo (la marca vertical es el mínimo). */
function NivelBar({ r }: { r: Existencia }) {
  const tope = Math.max(r.stock_minimo * 2, r.existencia_actual, 1);
  const pct = Math.min(100, (r.existencia_actual / tope) * 100);
  const min = Math.min(100, (r.stock_minimo / tope) * 100);
  const color = r.nivel === 'AGOTADO' ? 'bg-danger' : r.nivel === 'CRITICO' ? 'bg-warning' : 'bg-success';
  return (
    <div
      className="relative h-1.5 w-24 rounded-full bg-surface-2"
      role="img"
      aria-label={`${r.existencia_actual} de mínimo ${r.stock_minimo}`}
    >
      <div className={cn('h-full rounded-full', color)} style={{ width: `${pct}%` }} />
      {r.stock_minimo > 0 ? (
        <div className="absolute -top-0.5 h-2.5 w-px bg-fg-muted" style={{ left: `${min}%` }} aria-hidden />
      ) : null}
    </div>
  );
}

const clave = (r: Pick<Existencia, 'id_almacen' | 'id_producto'>) => `${r.id_almacen}-${r.id_producto}`;

export function ExistenciasPage() {
  const { usuario, sedeSeleccionada } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, 'inventarios', 'escribir');
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: 'id_sede,id_almacen,id_producto' });
  const [buscar, setBuscar] = useState(state.q);
  const [ajuste, setAjuste] = useState<Existencia | null>(null);
  const almacenes = useAlmacenes();
  const categorias = useCategorias();

  useEffect(() => setBuscar(state.q), [state.q]);
  useEffect(() => {
    const t = setTimeout(() => buscar !== state.q && update({ q: buscar }), 350);
    return () => clearTimeout(t);
  }, [buscar, state.q, update]);

  // La sede sale del selector del encabezado (INVENTARIO siempre queda en la suya; el servidor lo exige).
  const qs = useMemo(() => {
    const p = new URLSearchParams(apiQuery);
    if (sedeSeleccionada !== null) p.set('id_sede', String(sedeSeleccionada));
    return p.toString();
  }, [apiQuery, sedeSeleccionada]);

  const lista = useQuery({
    queryKey: ['inventarios', 'lista', qs],
    queryFn: ({ signal }) => api<Page<Existencia>>(`/inventarios/inventarios?${qs}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const resumen = useQuery({
    queryKey: ['inventarios', 'resumen', sedeSeleccionada],
    queryFn: ({ signal }) =>
      api<ResumenSede[]>(
        `/inventarios/inventarios/resumen${sedeSeleccionada !== null ? `?id_sede=${sedeSeleccionada}` : ''}`,
        { signal },
      ),
  });

  const opcAlmacenes = (almacenes.data ?? []).filter(
    (a) => sedeSeleccionada === null || a.id_sede === sedeSeleccionada,
  );

  // Detalle (?ver=almacen-producto): se consulta aparte para que el enlace funcione en cualquier página.
  const detalle = useQuery({
    queryKey: ['inventarios', 'detalle', ver],
    queryFn: ({ signal }) => {
      const [a, p] = (ver ?? '').split('-');
      return api<Page<Existencia>>(`/inventarios/inventarios?id_almacen=${a}&id_producto=${p}&pageSize=1`, {
        signal,
      });
    },
    enabled: !!ver && /^\d+-\d+$/.test(ver),
    select: (p) => p.data[0] ?? null,
  });
  const sel = detalle.data ?? null;

  const columns: Column<Existencia>[] = [
    {
      id: 'producto',
      header: 'Producto',
      sortKey: 'id_producto',
      enableHiding: false,
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <div className="font-medium">{r.producto ?? `Producto ${r.id_producto}`}</div>
          <div className="font-mono text-[12px] text-fg-muted">{r.sku}</div>
        </div>
      ),
    },
    { id: 'categoria', header: 'Categoría', cell: ({ row }) => row.original.categoria ?? '—' },
    {
      id: 'almacen',
      header: 'Almacén',
      sortKey: 'id_almacen',
      cell: ({ row: { original: r } }) => (
        <div>
          <div>{r.almacen}</div>
          <div className="text-[12px] text-fg-muted">{r.sede}</div>
        </div>
      ),
    },
    {
      id: 'existencia',
      header: 'Existencia',
      sortKey: 'existencia_actual',
      align: 'right',
      cell: ({ row }) => <span className="tabular-nums">{formatNumber(row.original.existencia_actual)}</span>,
    },
    {
      id: 'minimo',
      header: 'Mínimo',
      sortKey: 'stock_minimo',
      align: 'right',
      cell: ({ row }) => (
        <span className="tabular-nums text-fg-muted">{formatNumber(row.original.stock_minimo)}</span>
      ),
    },
    { id: 'barra', header: 'Nivel', cell: ({ row }) => <NivelBar r={row.original} /> },
    {
      id: 'estado',
      header: 'Alerta',
      sortKey: 'faltante',
      cell: ({ row }) => <NivelBadge nivel={row.original.nivel} />,
    },
    {
      id: 'actualizado',
      header: 'Actualizado',
      sortKey: 'fecha_actualizacion',
      hidden: true,
      cell: ({ row }) => formatDateTime(row.original.fecha_actualizacion),
    },
  ];

  const hayFiltros = state.q || Object.keys(state.filtros).length > 0;
  const tot = (resumen.data ?? []).reduce(
    (a, r) => ({
      unidades: a.unidades + r.unidades,
      agotados: a.agotados + r.agotados,
      bajo: a.bajo + r.bajo_minimo,
      registros: a.registros + r.registros,
    }),
    { unidades: 0, agotados: 0, bajo: 0, registros: 0 },
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Existencias</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Stock por almacén frente al mínimo. Los ajustes corrigen la existencia tras un conteo físico y
          quedan en el kardex.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { t: 'Registros', v: tot.registros, d: 'producto × almacén' },
          { t: 'Unidades', v: tot.unidades, d: 'en todos los almacenes' },
          {
            t: 'Bajo mínimo',
            v: tot.bajo,
            d: 'ver solo estos',
            f: { bajoMinimo: 'true', agotado: '' },
            i: AlertTriangle,
            c: 'text-warning',
          },
          {
            t: 'Agotados',
            v: tot.agotados,
            d: 'ver solo estos',
            f: { agotado: 'true', bajoMinimo: '' },
            i: PackageX,
            c: 'text-danger',
          },
        ].map((k) => (
          <Card key={k.t} className="p-4">
            {resumen.isLoading ? (
              <Skeleton className="h-12 w-full" />
            ) : (
              <>
                <div className="flex items-center gap-2 text-[13px] text-fg-muted">
                  {k.i ? <k.i className={cn('size-4', k.c)} aria-hidden /> : null}
                  {k.t}
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(k.v)}</div>
                {k.f ? (
                  <button
                    type="button"
                    className="text-[12.5px] text-accent hover:underline"
                    onClick={() => update(k.f)}
                  >
                    {k.d}
                  </button>
                ) : (
                  <div className="text-[12.5px] text-fg-subtle">{k.d}</div>
                )}
              </>
            )}
          </Card>
        ))}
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
            placeholder="Buscar por SKU o producto"
            aria-label="Buscar por SKU o producto"
            className="pl-9"
          />
        </div>
        <Select
          value={state.filtros.id_almacen ?? ''}
          onChange={(e) => update({ id_almacen: e.target.value })}
          aria-label="Almacén"
          className="w-52"
        >
          <option value="">Almacén: todos</option>
          {opcAlmacenes.map((a) => (
            <option key={a.id_almacen} value={a.id_almacen}>
              {a.nombre} · {a.sede}
            </option>
          ))}
        </Select>
        <Select
          value={state.filtros.id_categoria ?? ''}
          onChange={(e) => update({ id_categoria: e.target.value })}
          aria-label="Categoría"
          className="w-44"
        >
          <option value="">Categoría: todas</option>
          {(categorias.data ?? []).map((c) => (
            <option key={c.id_categoria} value={c.id_categoria}>
              {c.nombre}
            </option>
          ))}
        </Select>
        <Select
          value={state.filtros.agotado ? 'agotado' : state.filtros.bajoMinimo ? 'bajo' : ''}
          onChange={(e) =>
            update({
              agotado: e.target.value === 'agotado' ? 'true' : '',
              bajoMinimo: e.target.value === 'bajo' ? 'true' : '',
            })
          }
          aria-label="Alerta"
          className="w-44"
        >
          <option value="">Alerta: todas</option>
          <option value="bajo">Bajo mínimo</option>
          <option value="agotado">Agotados</option>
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
          {mensajeError(lista.error, 'No se pudo cargar el inventario.')}
        </div>
      ) : null}

      <DataTable
        id="existencias"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(clave(r))}
        rowKey={clave}
        selectedKey={ver}
      />

      <Sheet
        open={!!ver}
        onOpenChange={(o) => !o && setVer(null)}
        title={sel ? (sel.producto ?? `Producto ${sel.id_producto}`) : 'Existencia'}
        description={sel ? `${sel.sku} · ${sel.almacen} (${sel.sede})` : undefined}
        footer={
          sel && escribir ? (
            <Button onClick={() => setAjuste(sel)}>
              <ClipboardEdit /> Ajustar por conteo
            </Button>
          ) : undefined
        }
      >
        {detalle.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : detalle.isError ? (
          <p className="text-sm text-danger">
            {mensajeError(detalle.error, 'No se pudo cargar el detalle.')}
          </p>
        ) : sel ? (
          <DetalleExistencia r={sel} />
        ) : (
          <p className="text-sm text-fg-muted">No hay existencia registrada para ese producto y almacén.</p>
        )}
      </Sheet>

      <AjusteDialog
        r={ajuste}
        onClose={() => setAjuste(null)}
        onDone={() => {
          setAjuste(null);
          void qc.invalidateQueries({ queryKey: ['inventarios'] });
        }}
      />
    </div>
  );
}

function DetalleExistencia({ r }: { r: Existencia }) {
  const [page, setPage] = useState(1);
  const kardex = useQuery({
    queryKey: ['inventarios', 'kardex', r.id_almacen, r.id_producto, page],
    queryFn: ({ signal }) =>
      api<Page<Movimiento>>(
        `/inventarios/inventarios/${r.id_almacen}/${r.id_producto}/movimientos?page=${page}&pageSize=10`,
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-fg-muted">Alerta</dt>
        <dd>
          <NivelBadge nivel={r.nivel} />
        </dd>
        <dt className="text-fg-muted">Existencia</dt>
        <dd className="tabular-nums">{formatNumber(r.existencia_actual)}</dd>
        <dt className="text-fg-muted">Stock mínimo</dt>
        <dd className="tabular-nums">{formatNumber(r.stock_minimo)}</dd>
        <dt className="text-fg-muted">Categoría</dt>
        <dd>{r.categoria ?? '—'}</dd>
        <dt className="text-fg-muted">Producto</dt>
        <dd>{r.estado_producto === 'INACTIVO' ? 'Inactivo en catálogo' : 'Activo'}</dd>
        <dt className="text-fg-muted">Actualizado</dt>
        <dd>{formatDateTime(r.fecha_actualizacion)}</dd>
      </dl>

      <section aria-labelledby="kardex">
        <h3 id="kardex" className="mb-1 text-[13px] font-semibold">
          Kardex de la aplicación
        </h3>
        <p className="mb-3 text-[12.5px] text-fg-muted">
          Entradas, salidas y ajustes hechos desde esta aplicación. Los datos históricos cargados en la base
          no tienen kardex.
        </p>
        {kardex.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : kardex.data && kardex.data.total > 0 ? (
          <>
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {kardex.data.data.map((m) => (
                <li key={m.id_movimiento} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge
                        tono={m.tipo === 'ENTRADA' ? 'success' : m.tipo === 'SALIDA' ? 'info' : 'warning'}
                      >
                        {m.tipo === 'ENTRADA' ? 'Entrada' : m.tipo === 'SALIDA' ? 'Salida' : 'Ajuste'}
                      </Badge>
                      <span className="text-[12px] text-fg-muted">{formatDateTime(m.fecha)}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[12.5px] text-fg-muted">
                      {m.motivo ?? m.referencia}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className={m.cantidad > 0 ? 'text-success' : 'text-danger'}>
                      {m.cantidad > 0 ? '+' : ''}
                      {formatNumber(m.cantidad)}
                    </div>
                    <div className="text-[12px] text-fg-muted">→ {formatNumber(m.existencia_resultante)}</div>
                  </div>
                </li>
              ))}
            </ul>
            {kardex.data.totalPages > 1 ? (
              <div className="mt-2 flex items-center justify-end gap-2 text-[12.5px] text-fg-muted">
                <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Anterior
                </Button>
                {page} / {kardex.data.totalPages}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page >= kardex.data.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Siguiente
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[13px] text-fg-muted">
            Sin movimientos registrados por la aplicación.
          </p>
        )}
      </section>
    </div>
  );
}

function AjusteDialog({
  r,
  onClose,
  onDone,
}: {
  r: Existencia | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [contado, setContado] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<{ contado?: string; motivo?: string }>({});
  useEffect(() => {
    if (r) {
      setContado(String(r.existencia_actual));
      setMotivo('');
      setError({});
    }
  }, [r]);

  const ajustar = useMutation({
    mutationFn: () =>
      api<Existencia>('/inventarios/inventarios/ajustes', {
        method: 'POST',
        body: {
          id_almacen: r!.id_almacen,
          id_producto: r!.id_producto,
          existencia_nueva: Number(contado),
          motivo: motivo.trim(),
        },
      }),
    onSuccess: (x) => {
      toast.success(`Existencia ajustada a ${formatNumber(x.existencia_actual)}`);
      onDone();
    },
    onError: (e) => toast.error(mensajeError(e, 'No se pudo ajustar.')),
  });

  const n = Number(contado);
  const delta = r && contado !== '' && Number.isInteger(n) ? n - r.existencia_actual : null;

  const enviar = () => {
    const e: typeof error = {};
    if (contado === '' || !Number.isInteger(n) || n < 0) e.contado = 'Escriba un entero mayor o igual a 0';
    else if (delta === 0) e.contado = 'Es igual a la existencia registrada';
    if (motivo.trim().length < 5) e.motivo = 'Explique el motivo (mínimo 5 caracteres)';
    setError(e);
    if (!e.contado && !e.motivo) ajustar.mutate();
  };

  return (
    <Dialog
      open={!!r}
      onOpenChange={(o) => !o && onClose()}
      title="Ajustar por conteo físico"
      description={r ? `${r.sku} · ${r.producto} en ${r.almacen}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={ajustar.isPending} onClick={enviar}>
            Registrar ajuste
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="text-fg-muted">Registrada</div>
            <div className="text-lg font-semibold tabular-nums">{formatNumber(r?.existencia_actual)}</div>
          </div>
          <div>
            <div className="text-fg-muted">Diferencia</div>
            <div
              className={cn(
                'text-lg font-semibold tabular-nums',
                delta && delta > 0 && 'text-success',
                delta && delta < 0 && 'text-danger',
              )}
            >
              {delta === null ? '—' : `${delta > 0 ? '+' : ''}${formatNumber(delta)}`}
            </div>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contado">Existencia contada</Label>
          <Input
            id="contado"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={contado}
            onChange={(e) => setContado(e.target.value)}
            invalid={!!error.contado}
            aria-describedby={error.contado ? 'contado-err' : undefined}
          />
          <FieldError id="contado-err">{error.contado}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="motivo">Motivo</Label>
          <Input
            id="motivo"
            value={motivo}
            maxLength={255}
            placeholder="p. ej. Conteo cíclico de fin de mes"
            onChange={(e) => setMotivo(e.target.value)}
            invalid={!!error.motivo}
            aria-describedby={error.motivo ? 'motivo-err' : undefined}
          />
          <FieldError id="motivo-err">{error.motivo}</FieldError>
        </div>
      </form>
    </Dialog>
  );
}
