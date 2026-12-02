// Registro de una recepción (total o parcial). Las cantidades 0 se omiten; no se recibe más de lo pendiente.
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { FieldError, Input } from '@/components/ui/primitives';
import { Dialog } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { mensajeError } from '@/lib/inventario';
import { nuevaClave, type OrdenDetalle } from '@/lib/compras';

export function RecepcionDialog({
  orden,
  open,
  onClose,
  onDone,
}: {
  orden: OrdenDetalle;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const pendientes = orden.lineas.filter((l) => l.cantidad_pendiente > 0);
  const [cant, setCant] = useState<Record<number, string>>({});
  // Una clave por apertura del diálogo Y por contenido: reintentar las mismas cantidades reutiliza la
  // clave (no se registra dos veces); cambiarlas genera otra (si no, el servidor responde 422).
  const claves = useRef(new Map<string, string>());
  const claveDe = (firma: string) => {
    let c = claves.current.get(firma);
    if (!c) claves.current.set(firma, (c = nuevaClave()));
    return c;
  };

  useEffect(() => {
    if (open) {
      setCant(Object.fromEntries(pendientes.map((l) => [l.id_producto, String(l.cantidad_pendiente)])));
      claves.current.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orden.id_orden_compra]);

  const errores = new Map<number, string>();
  for (const l of pendientes) {
    const v = cant[l.id_producto] ?? '';
    const n = Number(v);
    if (v === '' || !Number.isInteger(n) || n < 0) errores.set(l.id_producto, 'Entero ≥ 0');
    else if (n > l.cantidad_pendiente) errores.set(l.id_producto, `Máximo ${l.cantidad_pendiente}`);
  }
  const total = pendientes.reduce((a, l) => a + (Number(cant[l.id_producto]) || 0), 0);
  const completa = pendientes.every((l) => Number(cant[l.id_producto]) === l.cantidad_pendiente);

  const enviar = useMutation({
    mutationFn: () => {
      const items = pendientes.map((l) => ({
        id_producto: l.id_producto,
        cantidad_recibida: Number(cant[l.id_producto]),
      }));
      return api<{ id_recepcion: number; orden: OrdenDetalle }>(
        `/compras/ordenes/${orden.id_orden_compra}/recepciones`,
        { method: 'POST', idempotencyKey: claveDe(JSON.stringify(items)), body: { items } },
      );
    },
    onSuccess: (r) => {
      toast.success(
        r.orden.estado === 'RECIBIDA'
          ? `Orden OC-${r.orden.id_orden_compra} recibida completa`
          : `Recepción registrada: ${formatNumber(total)} unidades al inventario`,
      );
      onDone();
    },
    onError: (e) => toast.error(mensajeError(e), { duration: 10_000 }),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      className="max-w-2xl"
      title={`Recibir mercancía · OC-${orden.id_orden_compra}`}
      description={`Entra al inventario de ${orden.almacen_destino}. Registre lo que llegó físicamente; lo que falte queda pendiente.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={enviar.isPending}
            disabled={errores.size > 0 || total === 0}
            onClick={() => enviar.mutate()}
          >
            {completa ? 'Recibir todo' : `Recibir ${formatNumber(total)} unidades (parcial)`}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            setCant(Object.fromEntries(pendientes.map((l) => [l.id_producto, String(l.cantidad_pendiente)])))
          }
        >
          Todo lo pendiente
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setCant(Object.fromEntries(pendientes.map((l) => [l.id_producto, '0'])))}
        >
          Poner en 0
        </Button>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-[12px] text-fg-muted">
          <tr>
            <th className="pb-2 font-medium">Producto</th>
            <th className="pb-2 text-right font-medium">Pedido</th>
            <th className="pb-2 text-right font-medium">Ya recibido</th>
            <th className="w-28 pb-2 pl-3 font-medium">Llega ahora</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {pendientes.map((l) => {
            const err = errores.get(l.id_producto);
            return (
              <tr key={l.id_producto}>
                <td className="py-2">
                  <div>{l.producto}</div>
                  <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                </td>
                <td className="py-2 text-right tabular-nums">{formatNumber(l.cantidad_solicitada)}</td>
                <td className="py-2 text-right tabular-nums text-fg-muted">
                  {formatNumber(l.cantidad_recibida)}
                </td>
                <td className="py-2 pl-3">
                  <Input
                    type="number"
                    min={0}
                    max={l.cantidad_pendiente}
                    aria-label={`Cantidad recibida de ${l.sku}`}
                    value={cant[l.id_producto] ?? ''}
                    invalid={!!err}
                    onChange={(e) => setCant({ ...cant, [l.id_producto]: e.target.value })}
                  />
                  <FieldError>{err}</FieldError>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-[12.5px] text-fg-muted">
        La orden queda {completa ? 'RECIBIDA' : 'PARCIAL'} después de esta recepción.
      </p>
    </Dialog>
  );
}
