// Relación producto ↔ proveedor (costo de referencia y plazo). Se muestra en el detalle de ambos.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { formatCOP } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/primitives';
import { ResourceForm, type FieldDef } from '@/components/data/ResourceForm';
import type { Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import type { Producto, ProductoProveedor, Proveedor } from '@/lib/catalogo';

const costoFields = (base: FieldDef[]): FieldDef[] => [
  ...base,
  {
    name: 'costo_referencia',
    label: 'Costo de referencia (COP)',
    type: 'money',
    min: 0,
    placeholder: '0.00',
  },
  { name: 'plazo_entrega_dias', label: 'Plazo de entrega (días)', type: 'int', min: 1, max: 365 },
];

export function RelacionProveedores({
  lado,
  id,
  filas,
  escribir,
}: {
  lado: 'producto' | 'proveedor';
  id: number;
  filas: ProductoProveedor[];
  escribir: boolean;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ open: boolean; fila?: ProductoProveedor }>({ open: false });
  const otros = useQuery({
    queryKey: ['catalogo', 'lista', lado === 'producto' ? 'proveedores-activos' : 'productos-activos'],
    queryFn: () =>
      api<Page<Proveedor | Producto>>(
        lado === 'producto'
          ? '/catalogo/proveedores?estado=ACTIVO&pageSize=200&sort=razon_social'
          : '/catalogo/productos?estado=ACTIVO&pageSize=200&sort=nombre',
      ),
    enabled: escribir && form.open && !form.fila,
    staleTime: 60_000,
  });

  const yaAsociados = new Set(filas.map((f) => (lado === 'producto' ? f.id_proveedor : f.id_producto)));
  const opciones = (otros.data?.data ?? [])
    .map((o) =>
      lado === 'producto'
        ? { value: String((o as Proveedor).id_proveedor), label: (o as Proveedor).razon_social }
        : {
            value: String((o as Producto).id_producto),
            label: `${(o as Producto).sku} · ${(o as Producto).nombre}`,
          },
    )
    .filter((o) => !yaAsociados.has(Number(o.value)));

  const campoOtro: FieldDef =
    lado === 'producto'
      ? { name: 'id_proveedor', label: 'Proveedor', type: 'select', options: opciones }
      : { name: 'id_producto', label: 'Producto', type: 'select', options: opciones };

  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['/catalogo/productos'] });
    void qc.invalidateQueries({ queryKey: ['/catalogo/proveedores'] });
  };

  const guardar = async (v: Record<string, unknown>) => {
    if (form.fila) {
      await api(`/catalogo/producto-proveedor/${form.fila.id_producto}/${form.fila.id_proveedor}`, {
        method: 'PATCH',
        body: v,
      });
    } else {
      await api('/catalogo/producto-proveedor', {
        method: 'POST',
        body: { ...v, [lado === 'producto' ? 'id_producto' : 'id_proveedor']: id },
      });
    }
    refrescar();
  };

  return (
    <section aria-labelledby="rel-titulo">
      <div className="mb-2 flex items-center justify-between">
        <h3 id="rel-titulo" className="text-sm font-semibold">
          {lado === 'producto' ? 'Proveedores que lo suministran' : 'Productos que suministra'}
          <span className="ml-1.5 font-normal text-fg-muted">({filas.length})</span>
        </h3>
        {escribir ? (
          <Button size="sm" variant="secondary" onClick={() => setForm({ open: true })}>
            <Plus /> Asociar
          </Button>
        ) : null}
      </div>
      {filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-[13px] text-fg-muted">
          Sin {lado === 'producto' ? 'proveedores asociados' : 'productos asociados'}.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {filas.map((f) => (
            <li
              key={`${f.id_producto}-${f.id_proveedor}`}
              className="flex items-center gap-3 px-3 py-2.5 text-sm"
            >
              <div className="min-w-0 flex-1">
                <Link
                  to={
                    lado === 'producto'
                      ? `/catalogo/proveedores?ver=${f.id_proveedor}`
                      : `/catalogo/productos?ver=${f.id_producto}`
                  }
                  className="block truncate font-medium hover:text-accent hover:underline"
                >
                  {lado === 'producto' ? f.proveedor : `${f.sku} · ${f.producto}`}
                </Link>
                <p className="text-[12.5px] text-fg-muted">
                  {formatCOP(f.costo_referencia)} · {f.plazo_entrega_dias} días
                </p>
              </div>
              {(lado === 'producto' ? f.estado_proveedor : f.estado_producto) === 'INACTIVO' ? (
                <StatusBadge estado="INACTIVO" />
              ) : null}
              {escribir ? (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="Editar costo y plazo"
                  onClick={() => setForm({ open: true, fila: f })}
                >
                  <Pencil />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ResourceForm
        open={form.open}
        onOpenChange={(open) => setForm((s) => ({ ...s, open }))}
        titulo={
          form.fila ? 'Editar costo y plazo' : lado === 'producto' ? 'Asociar proveedor' : 'Asociar producto'
        }
        fields={form.fila ? costoFields([]) : costoFields([campoOtro])}
        inicial={
          form.fila
            ? {
                costo_referencia: form.fila.costo_referencia,
                plazo_entrega_dias: form.fila.plazo_entrega_dias,
              }
            : undefined
        }
        onSubmit={guardar}
      />
    </section>
  );
}
