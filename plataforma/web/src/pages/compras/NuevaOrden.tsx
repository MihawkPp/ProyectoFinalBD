// Asistente de nueva orden de compra: proveedor y destino → productos (con costo de referencia) → resumen.
// El servidor recalcula y guarda el costo y el total; aquí solo se muestran (con decimal.js, nunca float).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import { Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatCOP, formatDate } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, FieldError, Input, Label } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import type { Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAlmacenes, type Producto, type ProductoProveedor, type Proveedor } from '@/lib/catalogo';
import { mensajeError } from '@/lib/inventario';
import { nuevaClave, type OrdenDetalle } from '@/lib/compras';
import { cn } from '@/lib/utils';
import { useProveedores } from './OrdenesPage';

interface Linea {
  id_producto: number;
  sku: string;
  nombre: string;
  cantidad: string;
  costo: string;
  /** Costo de referencia del proveedor (null si no lo suministra). */
  referencia: string | null;
  plazo: number | null;
}

const DINERO = /^\d{1,12}(\.\d{1,2})?$/;
const subtotal = (l: Linea) =>
  DINERO.test(l.costo) && /^\d+$/.test(l.cantidad) ? new Decimal(l.costo).mul(l.cantidad) : null;

export function NuevaOrden({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (o: OrdenDetalle) => void;
}) {
  const proveedores = useProveedores();
  const almacenes = useAlmacenes();
  const [paso, setPaso] = useState<1 | 2 | 3>(1);
  const [idProveedor, setIdProveedor] = useState('');
  const [idAlmacen, setIdAlmacen] = useState('');
  const [fecha, setFecha] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [q, setQ] = useState('');
  const [qDeb, setQDeb] = useState('');
  const [intento, setIntento] = useState(false);
  // Una clave por apertura Y por contenido: reenviar lo mismo la reutiliza (no duplica la orden);
  // corregir el formulario tras un error genera otra (si no, el servidor responde 422).
  const claves = useRef(new Map<string, string>());
  const claveDe = (firma: string) => {
    let c = claves.current.get(firma);
    if (!c) claves.current.set(firma, (c = nuevaClave()));
    return c;
  };

  useEffect(() => {
    if (open) {
      setPaso(1);
      setIdProveedor('');
      setIdAlmacen('');
      setFecha('');
      setLineas([]);
      setQ('');
      setIntento(false);
      claves.current.clear();
    }
  }, [open]);
  useEffect(() => {
    const t = setTimeout(() => setQDeb(q.trim().toLowerCase()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const suministra = useQuery({
    queryKey: ['catalogo', 'proveedor', idProveedor],
    queryFn: ({ signal }) =>
      api<Proveedor & { productos_detalle: ProductoProveedor[] }>(`/catalogo/proveedores/${idProveedor}`, {
        signal,
      }),
    enabled: open && !!idProveedor,
    select: (p) => p.productos_detalle.filter((x) => x.estado_producto === 'ACTIVO'),
  });
  // Otros productos del catálogo (el proveedor no los tiene registrados: el costo se escribe a mano).
  const otros = useQuery({
    queryKey: ['catalogo', 'buscar-productos', qDeb],
    queryFn: ({ signal }) =>
      api<Page<Producto>>(
        `/catalogo/productos?q=${encodeURIComponent(qDeb)}&estado=ACTIVO&pageSize=8&sort=sku`,
        {
          signal,
        },
      ),
    enabled: open && qDeb.length >= 2,
    select: (p) => p.data,
  });

  const ref = useMemo(
    () => new Map((suministra.data ?? []).map((r) => [r.id_producto, r])),
    [suministra.data],
  );
  const sugeridos = (suministra.data ?? []).filter(
    (r) => !qDeb || r.sku.toLowerCase().includes(qDeb) || r.producto.toLowerCase().includes(qDeb),
  );
  const extra = (otros.data ?? []).filter((p) => !ref.has(p.id_producto));

  const agregar = (p: { id_producto: number; sku: string; nombre: string }) => {
    if (lineas.some((l) => l.id_producto === p.id_producto)) return;
    const r = ref.get(p.id_producto);
    setLineas([
      ...lineas,
      {
        ...p,
        cantidad: '10',
        costo: r ? new Decimal(r.costo_referencia).toFixed(2) : '',
        referencia: r?.costo_referencia ?? null,
        plazo: r?.plazo_entrega_dias ?? null,
      },
    ]);
  };
  const cambiar = (id: number, patch: Partial<Linea>) =>
    setLineas(lineas.map((l) => (l.id_producto === id ? { ...l, ...patch } : l)));

  const prov = (proveedores.data ?? []).find((p) => String(p.id_proveedor) === idProveedor);
  const alm = (almacenes.data ?? []).find((a) => String(a.id_almacen) === idAlmacen);
  const total = lineas.reduce((a, l) => a.add(subtotal(l) ?? 0), new Decimal(0));
  const plazo = Math.max(0, ...lineas.map((l) => l.plazo ?? 0)) || 8;

  const err1: Record<string, string> = {};
  if (!idProveedor) err1.proveedor = 'Elija el proveedor';
  if (!idAlmacen) err1.almacen = 'Elija el almacén destino';
  const err2: Record<string, string> = {};
  if (lineas.length === 0) err2.lineas = 'Agregue al menos un producto';
  for (const l of lineas) {
    if (!/^\d+$/.test(l.cantidad) || Number(l.cantidad) <= 0)
      err2[`c${l.id_producto}`] = 'Entero mayor que 0';
    if (!DINERO.test(l.costo)) err2[`k${l.id_producto}`] = 'Costo sin separador de miles (p. ej. 12500.50)';
  }

  const crear = useMutation({
    mutationFn: () => {
      const body = {
        id_proveedor: Number(idProveedor),
        id_almacen_destino: Number(idAlmacen),
        ...(fecha ? { fecha_estimada: fecha } : {}),
        items: lineas.map((l) => ({
          id_producto: l.id_producto,
          cantidad: Number(l.cantidad),
          costo_unitario: l.costo,
        })),
      };
      return api<OrdenDetalle>('/compras/ordenes', {
        method: 'POST',
        idempotencyKey: claveDe(JSON.stringify(body)),
        body,
      });
    },
    onSuccess: (o) => {
      toast.success(`Orden OC-${o.id_orden_compra} emitida por ${formatCOP(o.total)}`);
      onCreated(o);
    },
    onError: (e) => toast.error(mensajeError(e, 'No se pudo crear la orden.'), { duration: 10_000 }),
  });

  const siguiente = () => {
    setIntento(true);
    if (paso === 1 && Object.keys(err1).length === 0) {
      setIntento(false);
      setPaso(2);
    } else if (paso === 2 && Object.keys(err2).length === 0) {
      setIntento(false);
      setPaso(3);
    }
  };
  const e1 = (k: string) => (intento && paso === 1 ? err1[k] : undefined);
  const e2 = (k: string) => (intento && paso === 2 ? err2[k] : undefined);

  const PASOS = ['Proveedor y destino', 'Productos', 'Resumen'];

  return (
    <Dialog
      open={open}
      onOpenChange={(x) => !x && onClose()}
      className="max-w-3xl"
      title="Nueva orden de compra"
      description="La orden queda EMITIDA. La mercancía entra al inventario cuando se registra la recepción."
      footer={
        <>
          {paso > 1 ? (
            <Button variant="secondary" onClick={() => setPaso((paso - 1) as 1 | 2)}>
              Atrás
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
          )}
          {paso < 3 ? (
            <Button onClick={siguiente}>Siguiente</Button>
          ) : (
            <Button loading={crear.isPending} onClick={() => crear.mutate()}>
              Emitir orden por {formatCOP(total.toFixed(2))}
            </Button>
          )}
        </>
      }
    >
      <ol className="mb-5 flex gap-2 text-[12.5px]" aria-label="Pasos">
        {PASOS.map((p, i) => (
          <li
            key={p}
            aria-current={paso === i + 1 ? 'step' : undefined}
            className={cn(
              'flex flex-1 items-center gap-2 rounded-lg border px-3 py-1.5',
              paso === i + 1 ? 'border-accent bg-accent-soft text-accent' : 'border-border text-fg-muted',
            )}
          >
            <span className="font-semibold">{i + 1}</span> {p}
          </li>
        ))}
      </ol>

      {paso === 1 ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="oc-proveedor">Proveedor</Label>
            <Select
              id="oc-proveedor"
              value={idProveedor}
              invalid={!!e1('proveedor')}
              onChange={(e) => {
                setIdProveedor(e.target.value);
                setLineas([]);
              }}
            >
              <option value="">Seleccione…</option>
              {(proveedores.data ?? [])
                .filter((p) => p.estado === 'ACTIVO')
                .map((p) => (
                  <option key={p.id_proveedor} value={p.id_proveedor}>
                    {p.razon_social} · {p.ciudad} ({p.productos} productos)
                  </option>
                ))}
            </Select>
            <FieldError>{e1('proveedor')}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="oc-almacen">Almacén destino</Label>
            <Select
              id="oc-almacen"
              value={idAlmacen}
              invalid={!!e1('almacen')}
              onChange={(e) => setIdAlmacen(e.target.value)}
            >
              <option value="">Seleccione…</option>
              {(almacenes.data ?? [])
                .filter((a) => a.estado === 'ACTIVO')
                .map((a) => (
                  <option key={a.id_almacen} value={a.id_almacen}>
                    {a.nombre} · {a.sede}
                  </option>
                ))}
            </Select>
            <FieldError>{e1('almacen')}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="oc-fecha">Entrega estimada (opcional)</Label>
            <Input id="oc-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            <p className="text-[12px] text-fg-muted">
              Si la deja vacía: hoy + el mayor plazo de entrega del proveedor.
            </p>
          </div>
        </div>
      ) : null}

      {paso === 2 ? (
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <Input
              className="pl-9"
              placeholder={`Filtrar productos de ${prov?.razon_social ?? 'el proveedor'} o buscar otros (SKU o nombre)`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Buscar productos"
            />
          </div>
          <div className="max-h-44 overflow-y-auto rounded-lg border border-border">
            <ul className="divide-y divide-border text-sm">
              {sugeridos.map((r) => {
                const ya = lineas.some((l) => l.id_producto === r.id_producto);
                return (
                  <li key={r.id_producto} className="flex items-center justify-between gap-3 px-3 py-1.5">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-[12px] text-fg-muted">{r.sku}</span> {r.producto}
                    </span>
                    <span className="flex shrink-0 items-center gap-3 text-[12px] text-fg-muted">
                      {formatCOP(r.costo_referencia)} · {r.plazo_entrega_dias} días
                      <Button
                        size="sm"
                        variant={ya ? 'ghost' : 'secondary'}
                        disabled={ya}
                        onClick={() =>
                          agregar({ id_producto: r.id_producto, sku: r.sku, nombre: r.producto })
                        }
                      >
                        {ya ? 'Agregado' : 'Agregar'}
                      </Button>
                    </span>
                  </li>
                );
              })}
              {extra.map((p) => {
                const ya = lineas.some((l) => l.id_producto === p.id_producto);
                return (
                  <li key={p.id_producto} className="flex items-center justify-between gap-3 px-3 py-1.5">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-[12px] text-fg-muted">{p.sku}</span> {p.nombre}{' '}
                      <Badge tono="neutral">No registrado con este proveedor</Badge>
                    </span>
                    <Button
                      size="sm"
                      variant={ya ? 'ghost' : 'secondary'}
                      disabled={ya}
                      onClick={() => agregar({ id_producto: p.id_producto, sku: p.sku, nombre: p.nombre })}
                    >
                      {ya ? 'Agregado' : 'Agregar'}
                    </Button>
                  </li>
                );
              })}
              {suministra.isLoading ? <li className="px-3 py-2 text-fg-muted">Cargando productos…</li> : null}
              {!suministra.isLoading && sugeridos.length === 0 && extra.length === 0 ? (
                <li className="px-3 py-2 text-[13px] text-fg-muted">
                  Sin coincidencias. Escriba al menos 2 letras para buscar en todo el catálogo.
                </li>
              ) : null}
            </ul>
          </div>

          {lineas.length > 0 ? (
            <table className="w-full text-sm">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="py-1.5 font-medium">Producto</th>
                  <th className="w-24 py-1.5 pl-2 font-medium">Cantidad</th>
                  <th className="w-36 py-1.5 pl-2 font-medium">Costo unitario</th>
                  <th className="py-1.5 text-right font-medium">Subtotal</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lineas.map((l) => (
                  <tr key={l.id_producto}>
                    <td className="py-2">
                      <div>{l.nombre}</div>
                      <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                    </td>
                    <td className="py-2 pl-2">
                      <Input
                        type="number"
                        min={1}
                        aria-label={`Cantidad de ${l.sku}`}
                        value={l.cantidad}
                        invalid={!!e2(`c${l.id_producto}`)}
                        onChange={(e) => cambiar(l.id_producto, { cantidad: e.target.value })}
                      />
                      <FieldError>{e2(`c${l.id_producto}`)}</FieldError>
                    </td>
                    <td className="py-2 pl-2">
                      <Input
                        inputMode="decimal"
                        aria-label={`Costo unitario de ${l.sku}`}
                        value={l.costo}
                        placeholder="0.00"
                        invalid={!!e2(`k${l.id_producto}`)}
                        onChange={(e) => cambiar(l.id_producto, { costo: e.target.value.trim() })}
                      />
                      {e2(`k${l.id_producto}`) ? (
                        <FieldError>{e2(`k${l.id_producto}`)}</FieldError>
                      ) : l.referencia &&
                        !new Decimal(l.referencia).eq(DINERO.test(l.costo) ? l.costo : 0) ? (
                        <div className="text-[12px] text-warning">Referencia {formatCOP(l.referencia)}</div>
                      ) : !l.referencia ? (
                        <div className="text-[12px] text-fg-muted">Sin costo de referencia</div>
                      ) : null}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {subtotal(l) ? formatCOP(subtotal(l)!.toFixed(2)) : '—'}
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
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="pt-2 text-right text-fg-muted">
                    Total
                  </td>
                  <td className="pt-2 text-right font-semibold tabular-nums">
                    {formatCOP(total.toFixed(2))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          ) : null}
          <FieldError>{e2('lineas')}</FieldError>
        </div>
      ) : null}

      {paso === 3 ? (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2">
            <dt className="text-fg-muted">Proveedor</dt>
            <dd>{prov?.razon_social}</dd>
            <dt className="text-fg-muted">Destino</dt>
            <dd>
              {alm?.nombre} · {alm?.sede}
            </dd>
            <dt className="text-fg-muted">Entrega estimada</dt>
            <dd>{fecha ? formatDate(fecha) : `En ${plazo} días (según el plazo del proveedor)`}</dd>
            <dt className="text-fg-muted">Productos</dt>
            <dd>
              {lineas.length} líneas · {lineas.reduce((a, l) => a + Number(l.cantidad), 0)} unidades
            </dd>
            <dt className="text-fg-muted">Total</dt>
            <dd className="text-base font-semibold tabular-nums">{formatCOP(total.toFixed(2))}</dd>
          </dl>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {lineas.map((l) => (
              <li key={l.id_producto} className="flex justify-between gap-3 px-3 py-1.5">
                <span>
                  <span className="font-mono text-[12px] text-fg-muted">{l.sku}</span> {l.nombre} ×{' '}
                  {l.cantidad}
                </span>
                <span className="tabular-nums">{formatCOP(subtotal(l)?.toFixed(2))}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Dialog>
  );
}
