// Tabla de datos con paginación, orden y filtros en el servidor (TanStack Table en modo manual).
// Columnas configurables (se recuerdan por tabla en localStorage) y estado en la URL.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import {
  Dropdown,
  DropdownCheckboxItem,
  DropdownContent,
  DropdownLabel,
  DropdownTrigger,
} from '@/components/ui/dropdown';
import { cn } from '@/lib/utils';
import { formatNumber } from '@empresa/shared/format';

export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type Column<T> = ColumnDef<T, unknown> & {
  /** Nombre del campo de orden en la API (lista blanca del servicio). */
  sortKey?: string;
  /** Oculta por defecto (el usuario la puede mostrar). */
  hidden?: boolean;
  align?: 'left' | 'right';
};

interface Props<T> {
  id: string;
  columns: Column<T>[];
  page: Page<T> | undefined;
  loading: boolean;
  sort: string | undefined;
  onSort: (sort: string | undefined) => void;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  onRowClick?: (row: T) => void;
  rowKey: (row: T) => string | number;
  empty?: ReactNode;
  selectedKey?: string | null;
}

function useColumnVisibility(id: string, columns: Column<unknown>[]) {
  const inicial = useMemo(() => {
    const def: VisibilityState = {};
    for (const c of columns) if (c.hidden && c.id) def[c.id] = false;
    try {
      return { ...def, ...(JSON.parse(localStorage.getItem(`tabla:${id}`) ?? '{}') as VisibilityState) };
    } catch {
      return def;
    }
  }, [id, columns]);
  const [vis, setVis] = useState<VisibilityState>(inicial);
  useEffect(() => localStorage.setItem(`tabla:${id}`, JSON.stringify(vis)), [id, vis]);
  return [vis, setVis] as const;
}

export function DataTable<T>({
  id,
  columns,
  page,
  loading,
  sort,
  onSort,
  onPage,
  onPageSize,
  onRowClick,
  rowKey,
  empty,
  selectedKey,
}: Props<T>) {
  const [visibility, setVisibility] = useColumnVisibility(id, columns as Column<unknown>[]);
  const table = useReactTable({
    data: page?.data ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    state: { columnVisibility: visibility },
    onColumnVisibilityChange: setVisibility,
    getRowId: (r) => String(rowKey(r)),
  });

  const sortDesc = sort?.startsWith('-') ?? false;
  const sortName = sort?.replace(/^-/, '');
  const toggleSort = (key: string) => {
    if (sortName !== key) onSort(key);
    else if (!sortDesc) onSort(`-${key}`);
    else onSort(undefined);
  };

  const visibles = table.getVisibleLeafColumns();
  const ocultables = table
    .getAllLeafColumns()
    .filter((c) => c.getCanHide() && typeof c.columnDef.header === 'string');
  const desde = page && page.total > 0 ? (page.page - 1) * page.pageSize + 1 : 0;
  const hasta = page ? Math.min(page.page * page.pageSize, page.total) : 0;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-surface-2/60">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-border">
                {hg.headers.map((h) => {
                  const def = h.column.columnDef as Column<T>;
                  const activo = def.sortKey && sortName === def.sortKey;
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      aria-sort={activo ? (sortDesc ? 'descending' : 'ascending') : undefined}
                      className={cn(
                        'whitespace-nowrap px-4 py-2.5 text-left text-[12.5px] font-medium text-fg-muted',
                        def.align === 'right' && 'text-right',
                      )}
                    >
                      {def.sortKey ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(def.sortKey!)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded hover:text-fg focus-visible:outline-2 focus-visible:outline-ring',
                            activo && 'text-fg',
                          )}
                        >
                          {flexRender(def.header, h.getContext())}
                          {activo ? (
                            sortDesc ? (
                              <ArrowDown className="size-3.5" aria-hidden />
                            ) : (
                              <ArrowUp className="size-3.5" aria-hidden />
                            )
                          ) : null}
                        </button>
                      ) : (
                        flexRender(def.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading && !page
              ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    {visibles.map((c) => (
                      <td key={c.id} className="px-4 py-3">
                        <Skeleton className="h-4 w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              : table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onRowClick(row.original);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                    aria-selected={selectedKey === row.id || undefined}
                    className={cn(
                      'border-b border-border transition-colors last:border-0',
                      onRowClick &&
                        'cursor-pointer hover:bg-surface-2/70 focus-visible:bg-surface-2 focus-visible:outline-none',
                      selectedKey === row.id && 'bg-accent-soft/50',
                      loading && 'opacity-60',
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn(
                          'whitespace-nowrap px-4 py-2.5',
                          (cell.column.columnDef as Column<T>).align === 'right' && 'text-right tabular-nums',
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
        {!loading && page && page.data.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-xl bg-surface-2 text-fg-muted">
              <Inbox className="size-5" aria-hidden />
            </span>
            {empty ?? (
              <>
                <p className="text-sm font-medium">No hay resultados</p>
                <p className="text-[13px] text-fg-muted">Pruebe con otra búsqueda o quite algún filtro.</p>
              </>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-[13px] text-fg-muted">
        <div className="flex items-center gap-3">
          <span aria-live="polite">
            {page ? `${formatNumber(desde)}–${formatNumber(hasta)} de ${formatNumber(page.total)}` : '—'}
          </span>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="Columnas visibles">
                <Columns3 /> Columnas
              </Button>
            </DropdownTrigger>
            <DropdownContent align="start">
              <DropdownLabel>Mostrar columnas</DropdownLabel>
              {ocultables.map((c) => (
                <DropdownCheckboxItem
                  key={c.id}
                  checked={c.getIsVisible()}
                  onCheckedChange={(v) => c.toggleVisibility(!!v)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {c.columnDef.header as string}
                </DropdownCheckboxItem>
              ))}
            </DropdownContent>
          </Dropdown>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2">
            <span className="hidden sm:inline">Filas</span>
            <Select
              value={String(page?.pageSize ?? 20)}
              onChange={(e) => onPageSize(Number(e.target.value))}
              aria-label="Filas por página"
              className="w-[4.5rem]"
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
          <Button
            variant="secondary"
            size="icon"
            className="size-8"
            disabled={!page || page.page <= 1}
            onClick={() => onPage(page!.page - 1)}
            aria-label="Página anterior"
          >
            <ChevronLeft />
          </Button>
          <span className="tabular-nums">{page ? `${page.page} / ${page.totalPages}` : '—'}</span>
          <Button
            variant="secondary"
            size="icon"
            className="size-8"
            disabled={!page || page.page >= page.totalPages}
            onClick={() => onPage(page!.page + 1)}
            aria-label="Página siguiente"
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
