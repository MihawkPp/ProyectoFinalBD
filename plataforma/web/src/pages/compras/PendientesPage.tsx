// Compras pendientes de recepción (vista_compras_pendientes): qué falta por llegar, de quién y a dónde.
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { formatDate, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAlmacenes } from '@/lib/catalogo';
import { useTableState } from '@/lib/useTableState';
import { mensajeError } from '@/lib/inventario';
import type { Pendiente } from '@/lib/compras';
import { useProveedores } from './OrdenesPage';

export function PendientesPage() {
  const navigate = useNavigate();
  const { state, update, apiQuery } = useTableState({ sort: 'fecha_estimada' });
  const [buscar, setBuscar] = useState(state.q);
  const proveedores = useProveedores();
  const almacenes = useAlmacenes();

  useEffect(() => setBuscar(state.q), [state.q]);
  useEffect(() => {
    const t = setTimeout(() => buscar !== state.q && update({ q: buscar }), 350);
    return () => clearTimeout(t);
  }, [buscar, state.q, update]);

  const lista = useQuery({
    queryKey: ['compras', 'pendientes', apiQuery],
    queryFn: ({ signal }) =>
      api<Page<Pendiente> & { unidades_pendientes: number }>(`/compras/ordenes/pendientes?${apiQuery}`, {
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<Pendiente>[] = [
    {
      id: 'orden',
      header: 'Orden',
      sortKey: 'id_orden_compra',
      enableHiding: false,
      cell: ({ row: { original: r } }) => (
        <span className="inline-flex items-center gap-1.5">
          <span className="font-mono text-[12.5px]">OC-{r.id_orden_compra}</span>
          <StatusBadge estado={r.estado_orden} />
        </span>
      ),
    },
    {
      id: 'producto',
      header: 'Producto',
      sortKey: 'id_producto',
      enableHiding: false,
      cell: ({ row: { original: r } }) => (
        <div>
          <div className="font-medium">{r.producto}</div>
          <div className="font-mono text-[12px] text-fg-muted">{r.sku}</div>
        </div>
      ),
    },
    { id: 'proveedor', header: 'Proveedor', cell: ({ row }) => row.original.proveedor },
    { id: 'destino', header: 'Destino', cell: ({ row }) => row.original.almacen_destino },
    {
      id: 'estimada',
      header: 'Entrega estimada',
      sortKey: 'fecha_estimada',
      cell: ({ row: { original: r } }) => (
        <span className="inline-flex items-center gap-1.5">
          {formatDate(r.fecha_estimada)}
          {r.vencida ? <Badge tono="danger">Vencida</Badge> : null}
        </span>
      ),
    },
    {
      id: 'solicitada',
      header: 'Pedido',
      align: 'right',
      cell: ({ row }) => (
        <span className="tabular-nums">{formatNumber(row.original.cantidad_solicitada)}</span>
      ),
    },
    {
      id: 'recibida',
      header: 'Recibido',
      align: 'right',
      cell: ({ row }) => (
        <span className="tabular-nums text-fg-muted">{formatNumber(row.original.cantidad_recibida)}</span>
      ),
    },
    {
      id: 'pendiente',
      header: 'Pendiente',
      sortKey: 'cantidad_pendiente',
      align: 'right',
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums">{formatNumber(row.original.cantidad_pendiente)}</span>
      ),
    },
  ];

  const hayFiltros = state.q || Object.keys(state.filtros).length > 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Compras pendientes</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Productos de órdenes emitidas o parciales que todavía no han llegado. Clic en una fila para abrir la
          orden.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-[13px] text-fg-muted">Líneas pendientes</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(lista.data?.total)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-[13px] text-fg-muted">Unidades por recibir</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {formatNumber(lista.data?.unidades_pendientes)}
          </div>
        </Card>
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
          {mensajeError(lista.error, 'No se pudieron cargar las compras pendientes.')}
        </div>
      ) : null}

      <DataTable
        id="compras-pendientes"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        onRowClick={(r) => navigate(`/compras/ordenes?ver=${r.id_orden_compra}`)}
        rowKey={(r) => `${r.id_orden_compra}-${r.id_producto}`}
      />
    </div>
  );
}
