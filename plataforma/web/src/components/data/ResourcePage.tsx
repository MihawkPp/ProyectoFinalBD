// Página de listado + detalle lateral + alta/edición para un recurso de la API.
// Paginación, orden, búsqueda y filtros viven en la URL; las escrituras solo se ofrecen a quien puede escribir.
import { useEffect, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { puede, type Dominio } from '@empresa/shared/permissions';
import { Button } from '@/components/ui/button';
import { Input, Skeleton, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog, Sheet } from '@/components/ui/dialog';
import { DataTable, type Column, type Page } from './DataTable';
import { ResourceForm, type FieldDef, type Opcion } from './ResourceForm';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTableState } from '@/lib/useTableState';

export interface Filtro {
  name: string;
  label: string;
  options: Opcion[];
}

export interface DetalleCampo<T> {
  label: string;
  value: (row: T) => ReactNode;
}

export interface ResourceConfig<T> {
  id: string;
  dominio: Dominio;
  /** Ruta de la API bajo /api, p. ej. `/catalogo/productos`. */
  endpoint: string;
  titulo: string;
  descripcion: string;
  singular: string;
  rowKey: (row: T) => number;
  nombre: (row: T) => string;
  subtitulo?: (row: T) => string;
  columns: Column<T>[];
  filtros?: Filtro[];
  buscar?: string;
  defaultSort?: string;
  fields: FieldDef[];
  /** Valores iniciales del formulario de edición a partir del registro. */
  toForm?: (row: T) => Record<string, unknown>;
  detalle: DetalleCampo<T>[];
  /** Contenido adicional del panel (relaciones), recibe el detalle completo de la API. */
  extra?: (row: T, puedeEscribir: boolean) => ReactNode;
  /** Barra superior adicional (p. ej. pestañas). */
  arriba?: ReactNode;
}

export function ResourcePage<T extends { estado: string }>({ config }: { config: ResourceConfig<T> }) {
  const { usuario } = useAuth();
  const qc = useQueryClient();
  const escribir = !!usuario && puede(usuario.rol, config.dominio, 'escribir');
  const { state, update, apiQuery, ver, setVer } = useTableState({ sort: config.defaultSort });
  const [buscar, setBuscar] = useState(state.q);
  const [form, setForm] = useState<{ open: boolean; row?: T }>({ open: false });
  const [confirmar, setConfirmar] = useState<T | null>(null);

  // Búsqueda con espera corta para no consultar en cada tecla.
  useEffect(() => setBuscar(state.q), [state.q]);
  useEffect(() => {
    const t = setTimeout(() => buscar !== state.q && update({ q: buscar }), 350);
    return () => clearTimeout(t);
  }, [buscar, state.q, update]);

  const lista = useQuery({
    queryKey: [config.endpoint, 'lista', apiQuery],
    queryFn: ({ signal }) => api<Page<T>>(`${config.endpoint}?${apiQuery}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const detalle = useQuery({
    queryKey: [config.endpoint, 'detalle', ver],
    queryFn: ({ signal }) => api<T>(`${config.endpoint}/${ver}`, { signal }),
    enabled: !!ver,
  });

  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: [config.endpoint] });
    void qc.invalidateQueries({ queryKey: ['catalogo', 'lista'] });
  };

  const guardar = (values: Record<string, unknown>) =>
    form.row
      ? api<T>(`${config.endpoint}/${config.rowKey(form.row)}`, { method: 'PATCH', body: values }).then(
          invalidar,
        )
      : api<T>(config.endpoint, { method: 'POST', body: values }).then((r) => {
          invalidar();
          setVer(config.rowKey(r));
        });

  const cambiarEstado = useMutation({
    mutationFn: (row: T) =>
      api<T>(`${config.endpoint}/${config.rowKey(row)}`, {
        method: 'PATCH',
        body: { estado: row.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO' },
      }),
    onSuccess: (r) => {
      toast.success(r.estado === 'ACTIVO' ? `${config.singular} activado` : `${config.singular} inactivado`);
      invalidar();
      setConfirmar(null);
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'No se pudo cambiar el estado.',
      ),
  });

  const sel = detalle.data;
  const hayFiltros = state.q || Object.keys(state.filtros).length > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{config.titulo}</h1>
          <p className="mt-1 text-sm text-fg-muted">{config.descripcion}</p>
        </div>
        {escribir ? (
          <Button onClick={() => setForm({ open: true })}>
            <Plus /> Nuevo {config.singular.toLowerCase()}
          </Button>
        ) : null}
      </div>

      {config.arriba}

      <div className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <Input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder={config.buscar ?? 'Buscar…'}
            aria-label={config.buscar ?? 'Buscar'}
            className="pl-9"
          />
        </div>
        {config.filtros?.map((f) => (
          <Select
            key={f.name}
            value={state.filtros[f.name] ?? ''}
            onChange={(e) => update({ [f.name]: e.target.value })}
            aria-label={f.label}
            className="w-44"
          >
            <option value="">{f.label}: todos</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        ))}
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
          {lista.error instanceof ApiError
            ? (lista.error.problem.detail ?? lista.error.problem.title)
            : 'No se pudo cargar.'}
        </div>
      ) : null}

      <DataTable
        id={config.id}
        columns={config.columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => setVer(config.rowKey(r))}
        rowKey={config.rowKey}
        selectedKey={ver}
      />

      <Sheet
        open={!!ver}
        onOpenChange={(o) => !o && setVer(null)}
        title={sel ? config.nombre(sel) : 'Cargando…'}
        description={sel && config.subtitulo ? config.subtitulo(sel) : undefined}
        footer={
          sel && escribir ? (
            <>
              <Button variant="secondary" onClick={() => setConfirmar(sel)}>
                <Power /> {sel.estado === 'ACTIVO' ? 'Inactivar' : 'Activar'}
              </Button>
              <Button onClick={() => setForm({ open: true, row: sel })}>
                <Pencil /> Editar
              </Button>
            </>
          ) : undefined
        }
      >
        {detalle.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : detalle.isError ? (
          <p className="text-sm text-danger">
            {detalle.error instanceof ApiError
              ? detalle.error.problem.detail
              : 'No se pudo cargar el detalle.'}
          </p>
        ) : sel ? (
          <div className="space-y-6">
            <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-fg-muted">Estado</dt>
              <dd>
                <StatusBadge estado={sel.estado} />
              </dd>
              {config.detalle.map((d) => (
                <div key={d.label} className="contents">
                  <dt className="text-fg-muted">{d.label}</dt>
                  <dd className="min-w-0 break-words">{d.value(sel)}</dd>
                </div>
              ))}
            </dl>
            {config.extra?.(sel, escribir)}
          </div>
        ) : null}
      </Sheet>

      <ResourceForm
        open={form.open}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        titulo={
          form.row ? `Editar ${config.singular.toLowerCase()}` : `Nuevo ${config.singular.toLowerCase()}`
        }
        fields={config.fields}
        inicial={form.row ? (config.toForm?.(form.row) ?? (form.row as Record<string, unknown>)) : undefined}
        onSubmit={guardar}
      />

      <Dialog
        open={!!confirmar}
        onOpenChange={(o) => !o && setConfirmar(null)}
        title={
          confirmar?.estado === 'ACTIVO'
            ? `¿Inactivar ${config.singular.toLowerCase()}?`
            : `¿Activar ${config.singular.toLowerCase()}?`
        }
        description={
          confirmar?.estado === 'ACTIVO'
            ? 'El registro no se borra: queda INACTIVO y deja de ofrecerse en las operaciones nuevas. Puede reactivarlo después.'
            : 'El registro volverá a estar disponible en las operaciones nuevas.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmar(null)}>
              Cancelar
            </Button>
            <Button
              variant={confirmar?.estado === 'ACTIVO' ? 'danger' : 'primary'}
              loading={cambiarEstado.isPending}
              onClick={() => confirmar && cambiarEstado.mutate(confirmar)}
            >
              {confirmar?.estado === 'ACTIVO' ? 'Inactivar' : 'Activar'}
            </Button>
          </>
        }
      >
        <p className="text-sm">{confirmar ? config.nombre(confirmar) : null}</p>
      </Dialog>
    </div>
  );
}
