// Asistente de pedido: cliente y almacén → productos con verificación de stock → resumen → crear.
// El precio es el de lista vigente (lo fija el servidor); el stock se vuelve a verificar al crear y al despachar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import { AlertTriangle, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatCOP, formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Badge, FieldError, Input, Label } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import type { Page } from '@/components/data/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAlmacenes, type Cliente, type Producto } from '@/lib/catalogo';
import { mensajeError } from '@/lib/inventario';
import { nuevaClave } from '@/lib/compras';
import { MATRIZ } from '@empresa/shared/permissions';
import { numeroPedido, type Disponibilidad, type PedidoDetalle } from '@/lib/ventas';
import { cn } from '@/lib/utils';

interface Linea {
  id_producto: number;
  sku: string;
  nombre: string;
  cantidad: string;
}

function useDebounced(v: string, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v.trim()), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function NuevoPedido({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (p: PedidoDetalle) => void;
}) {
  const { usuario } = useAuth();
  const sedePropia = usuario && MATRIZ.ventas[usuario.rol].alcance === 'sede' ? usuario.id_sede : null;
  const [paso, setPaso] = useState<1 | 2 | 3>(1);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [qCliente, setQCliente] = useState('');
  const [idAlmacen, setIdAlmacen] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [q, setQ] = useState('');
  const [intento, setIntento] = useState(false);
  const claves = useRef(new Map<string, string>());
  const qClienteDeb = useDebounced(qCliente);
  const qDeb = useDebounced(q);
  const almacenes = useAlmacenes();

  useEffect(() => {
    if (open) {
      setPaso(1);
      setCliente(null);
      setQCliente('');
      setIdAlmacen('');
      setLineas([]);
      setQ('');
      setIntento(false);
      claves.current.clear();
    }
  }, [open]);

  const opcionesAlmacen = (almacenes.data ?? []).filter(
    (a) =>
      a.estado === 'ACTIVO' &&
      a.tipo_almacen !== 'DEVOLUCIONES' &&
      (sedePropia === null || a.id_sede === sedePropia),
  );
  // Un vendedor con un solo almacén en su sede lo tiene preseleccionado.
  useEffect(() => {
    if (open && !idAlmacen && opcionesAlmacen.length === 1)
      setIdAlmacen(String(opcionesAlmacen[0]!.id_almacen));
  }, [open, idAlmacen, opcionesAlmacen]);

  const clientes = useQuery({
    queryKey: ['catalogo', 'buscar-clientes', qClienteDeb],
    queryFn: ({ signal }) =>
      api<Page<Cliente>>(
        `/catalogo/clientes?estado=ACTIVO&pageSize=8&sort=nombre_completo${qClienteDeb ? `&q=${encodeURIComponent(qClienteDeb)}` : ''}`,
        { signal },
      ),
    enabled: open && paso === 1,
    select: (p) => p.data,
  });
  const productos = useQuery({
    queryKey: ['catalogo', 'buscar-productos', qDeb],
    queryFn: ({ signal }) =>
      api<Page<Producto>>(
        `/catalogo/productos?estado=ACTIVO&pageSize=8&sort=sku${qDeb ? `&q=${encodeURIComponent(qDeb)}` : ''}`,
        { signal },
      ),
    enabled: open && paso === 2,
    select: (p) => p.data,
  });
  const ids = lineas.map((l) => l.id_producto).join(',');
  const disp = useQuery({
    queryKey: ['ventas', 'disponibilidad', idAlmacen, ids],
    queryFn: ({ signal }) =>
      api<Disponibilidad>(`/ventas/pedidos/disponibilidad?id_almacen=${idAlmacen}&ids=${ids}`, { signal }),
    enabled: open && !!idAlmacen && ids.length > 0,
  });
  const info = useMemo(
    () => new Map((disp.data?.productos ?? []).map((p) => [p.id_producto, p])),
    [disp.data],
  );

  const agregar = (p: Producto) => {
    if (lineas.some((l) => l.id_producto === p.id_producto)) return;
    setLineas([...lineas, { id_producto: p.id_producto, sku: p.sku, nombre: p.nombre, cantidad: '1' }]);
  };
  const cambiar = (id: number, cantidad: string) =>
    setLineas(lineas.map((l) => (l.id_producto === id ? { ...l, cantidad } : l)));

  const subtotal = (l: Linea) => {
    const precio = info.get(l.id_producto)?.precio_lista;
    return precio && /^\d+$/.test(l.cantidad) ? new Decimal(precio).times(l.cantidad) : null;
  };
  const total = lineas.reduce((a, l) => a.add(subtotal(l) ?? 0), new Decimal(0));

  const err1: Record<string, string> = {};
  if (!cliente) err1.cliente = 'Elija el cliente';
  if (!idAlmacen) err1.almacen = 'Elija el almacén de despacho';
  const err2: Record<string, string> = {};
  if (lineas.length === 0) err2.lineas = 'Agregue al menos un producto';
  for (const l of lineas) {
    const n = Number(l.cantidad);
    const stock = info.get(l.id_producto)?.existencia_actual;
    if (!/^\d+$/.test(l.cantidad) || n <= 0) err2[`c${l.id_producto}`] = 'Entero mayor que 0';
    else if (stock !== undefined && n > stock) err2[`c${l.id_producto}`] = `Solo hay ${formatNumber(stock)}`;
  }

  const crear = useMutation({
    mutationFn: () => {
      const body = {
        id_almacen: Number(idAlmacen),
        id_cliente: cliente!.id_cliente,
        items: lineas.map((l) => ({ id_producto: l.id_producto, cantidad: Number(l.cantidad) })),
      };
      const firma = JSON.stringify(body);
      let clave = claves.current.get(firma);
      if (!clave) claves.current.set(firma, (clave = nuevaClave()));
      return api<PedidoDetalle>('/ventas/pedidos', { method: 'POST', idempotencyKey: clave, body });
    },
    onSuccess: (p) => {
      toast.success(`Pedido ${numeroPedido(p)} creado por ${formatCOP(p.total)}`);
      onCreated(p);
    },
    onError: (e) => toast.error(mensajeError(e, 'No se pudo crear el pedido.'), { duration: 10_000 }),
  });

  const siguiente = () => {
    setIntento(true);
    if (paso === 1 && Object.keys(err1).length === 0) {
      setIntento(false);
      setPaso(2);
    } else if (paso === 2 && Object.keys(err2).length === 0 && !disp.isFetching) {
      setIntento(false);
      setPaso(3);
    }
  };
  const e1 = (k: string) => (intento && paso === 1 ? err1[k] : undefined);
  const e2 = (k: string) => (paso === 2 && (intento || k.startsWith('c')) ? err2[k] : undefined);
  const almacen = opcionesAlmacen.find((a) => String(a.id_almacen) === idAlmacen);
  const PASOS = ['Cliente y almacén', 'Productos', 'Resumen'];

  return (
    <Dialog
      open={open}
      onOpenChange={(x) => !x && onClose()}
      className="max-w-3xl"
      title="Nuevo pedido"
      description="El pedido queda PENDIENTE. El inventario se descuenta al despacharlo."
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
              Crear pedido por {formatCOP(total.toFixed(2))}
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
        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="pv-cliente">Cliente</Label>
            {cliente ? (
              <div className="flex items-center justify-between rounded-lg border border-accent bg-accent-soft px-3 py-2 text-sm">
                <span>
                  <span className="font-medium">{cliente.nombre_completo}</span>{' '}
                  <span className="text-fg-muted">
                    {cliente.tipo_documento} {cliente.num_documento}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => setCliente(null)}>
                  Cambiar
                </Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                    aria-hidden
                  />
                  <Input
                    id="pv-cliente"
                    className="pl-9"
                    placeholder="Buscar por nombre o documento"
                    value={qCliente}
                    invalid={!!e1('cliente')}
                    onChange={(e) => setQCliente(e.target.value)}
                  />
                </div>
                <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
                  {(clientes.data ?? []).map((c) => (
                    <li key={c.id_cliente}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                        onClick={() => setCliente(c)}
                      >
                        <span className="font-medium">{c.nombre_completo}</span>
                        <span className="text-[12px] text-fg-muted">
                          {c.tipo_documento} {c.num_documento}
                        </span>
                      </button>
                    </li>
                  ))}
                  {clientes.data?.length === 0 ? (
                    <li className="px-3 py-3 text-center text-[13px] text-fg-muted">
                      Sin clientes activos con ese texto.
                    </li>
                  ) : null}
                </ul>
              </>
            )}
            <FieldError>{e1('cliente')}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pv-almacen">Almacén de despacho</Label>
            <Select
              id="pv-almacen"
              value={idAlmacen}
              invalid={!!e1('almacen')}
              onChange={(e) => setIdAlmacen(e.target.value)}
            >
              <option value="">Seleccione…</option>
              {opcionesAlmacen.map((a) => (
                <option key={a.id_almacen} value={a.id_almacen}>
                  {a.nombre} · {a.sede}
                </option>
              ))}
            </Select>
            <FieldError>{e1('almacen')}</FieldError>
            {sedePropia !== null ? (
              <p className="text-[12px] text-fg-muted">Solo se muestran los almacenes de su sede.</p>
            ) : null}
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
              placeholder="Buscar productos activos (SKU o nombre)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Buscar productos"
            />
          </div>
          <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {(productos.data ?? []).map((p) => {
              const ya = lineas.some((l) => l.id_producto === p.id_producto);
              return (
                <li key={p.id_producto} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-[12px] text-fg-muted">{p.sku}</span> {p.nombre}
                  </span>
                  <span className="flex shrink-0 items-center gap-3 text-[12px] text-fg-muted">
                    {formatCOP(p.precio_lista)}
                    <Button
                      size="sm"
                      variant={ya ? 'ghost' : 'secondary'}
                      disabled={ya}
                      onClick={() => agregar(p)}
                    >
                      {ya ? 'Agregado' : 'Agregar'}
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>

          {lineas.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[13px] text-fg-muted">
              {e2('lineas') ?? 'Agregue productos desde la búsqueda.'}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="pb-2 font-medium">Producto</th>
                  <th className="pb-2 text-right font-medium">En {almacen?.nombre ?? 'almacén'}</th>
                  <th className="pb-2 pl-3 font-medium">Cantidad</th>
                  <th className="pb-2 text-right font-medium">Subtotal</th>
                  <th className="sr-only">Quitar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lineas.map((l) => {
                  const i = info.get(l.id_producto);
                  const err = e2(`c${l.id_producto}`);
                  return (
                    <tr key={l.id_producto}>
                      <td className="py-2">
                        <div>{l.nombre}</div>
                        <div className="text-[12px] text-fg-muted">
                          <span className="font-mono">{l.sku}</span>
                          {i?.precio_lista ? ` · ${formatCOP(i.precio_lista)} c/u` : null}
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {disp.isFetching && !i ? (
                          '…'
                        ) : i?.existencia_actual === 0 ? (
                          <Badge tono="danger">Agotado</Badge>
                        ) : (
                          formatNumber(i?.existencia_actual ?? 0)
                        )}
                      </td>
                      <td className="py-2 pl-3">
                        <Input
                          className="w-24"
                          inputMode="numeric"
                          aria-label={`Cantidad de ${l.sku}`}
                          value={l.cantidad}
                          invalid={!!err}
                          onChange={(e) => cambiar(l.id_producto, e.target.value)}
                        />
                        <FieldError>{err}</FieldError>
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {subtotal(l) ? formatCOP(subtotal(l)!.toFixed(2)) : '—'}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <Button
                          size="icon"
                          variant="ghost"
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
          )}
          {disp.isError ? (
            <p className="flex items-center gap-2 text-[12.5px] text-warning">
              <AlertTriangle className="size-4" aria-hidden />
              {mensajeError(disp.error, 'No se pudo verificar el stock en este momento.')}
            </p>
          ) : null}
        </div>
      ) : null}

      {paso === 3 && cliente ? (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2">
            <dt className="text-fg-muted">Cliente</dt>
            <dd>
              {cliente.nombre_completo}{' '}
              <span className="text-fg-muted">
                {cliente.tipo_documento} {cliente.num_documento}
              </span>
            </dd>
            <dt className="text-fg-muted">Almacén</dt>
            <dd>
              {almacen?.nombre} · {almacen?.sede}
            </dd>
            <dt className="text-fg-muted">Productos</dt>
            <dd>
              {lineas.length} líneas · {formatNumber(lineas.reduce((a, l) => a + Number(l.cantidad), 0))}{' '}
              unidades
            </dd>
            <dt className="text-fg-muted">Total</dt>
            <dd className="text-base font-semibold tabular-nums">{formatCOP(total.toFixed(2))}</dd>
          </dl>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {lineas.map((l) => (
              <li key={l.id_producto} className="flex justify-between gap-3 px-3 py-1.5">
                <span>
                  <span className="font-mono text-[12px] text-fg-muted">{l.sku}</span> {l.nombre} ×{' '}
                  {formatNumber(Number(l.cantidad))}
                </span>
                <span className="tabular-nums">{formatCOP(subtotal(l)?.toFixed(2) ?? '0')}</span>
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-fg-muted">
            Precios de lista vigentes; quedan guardados en el pedido. El stock se vuelve a verificar al
            despachar.
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
