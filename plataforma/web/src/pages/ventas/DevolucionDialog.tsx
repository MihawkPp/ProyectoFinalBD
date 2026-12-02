// Solicitar una devolución de un pedido ENTREGADO: cantidad por producto (hasta lo vendido menos lo ya devuelto),
// condición y motivo. Queda SOLICITADA; al aprobarla entra al inventario.
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatNumber } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { mensajeError } from '@/lib/inventario';
import { nuevaClave } from '@/lib/compras';
import { CONDICIONES, numeroPedido, type Condicion, type Devolucion, type PedidoDetalle } from '@/lib/ventas';

export function DevolucionDialog({
  pedido,
  open,
  onClose,
  onDone,
}: {
  pedido: PedidoDetalle;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const lineas = pedido.lineas.filter((l) => l.cantidad > l.devuelto);
  const [cant, setCant] = useState<Record<number, string>>({});
  const [cond, setCond] = useState<Record<number, Condicion>>({});
  const [motivo, setMotivo] = useState('');
  const [intento, setIntento] = useState(false);
  const claves = useRef(new Map<string, string>());

  useEffect(() => {
    if (open) {
      setCant(Object.fromEntries(lineas.map((l) => [l.id_producto, '0'])));
      setCond(Object.fromEntries(lineas.map((l) => [l.id_producto, 'NUEVO' as Condicion])));
      setMotivo('');
      setIntento(false);
      claves.current.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pedido.id_pedido]);

  const errores = new Map<number, string>();
  for (const l of lineas) {
    const v = cant[l.id_producto] ?? '';
    const n = Number(v);
    const max = l.cantidad - l.devuelto;
    if (v === '' || !Number.isInteger(n) || n < 0) errores.set(l.id_producto, 'Entero ≥ 0');
    else if (n > max) errores.set(l.id_producto, `Máximo ${max}`);
  }
  const total = lineas.reduce((a, l) => a + (Number(cant[l.id_producto]) || 0), 0);
  const errMotivo = motivo.trim() ? undefined : 'Indique el motivo';
  const valido = errores.size === 0 && total > 0 && !errMotivo;

  const enviar = useMutation({
    mutationFn: () => {
      const body = {
        motivo: motivo.trim(),
        items: lineas
          .filter((l) => Number(cant[l.id_producto]) > 0)
          .map((l) => ({
            id_producto: l.id_producto,
            cantidad: Number(cant[l.id_producto]),
            condicion_producto: cond[l.id_producto] ?? 'NUEVO',
          })),
      };
      const firma = JSON.stringify(body);
      let clave = claves.current.get(firma);
      if (!clave) claves.current.set(firma, (clave = nuevaClave()));
      return api<Devolucion>(`/ventas/pedidos/${pedido.id_sede}/${pedido.id_pedido}/devoluciones`, {
        method: 'POST',
        idempotencyKey: clave,
        body,
      });
    },
    onSuccess: (d) => {
      toast.success(`Devolución DEV-${d.id_devolucion} solicitada: queda pendiente de aprobación`);
      onDone();
    },
    onError: (e) => toast.error(mensajeError(e), { duration: 10_000 }),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      className="max-w-2xl"
      title={`Devolución · ${numeroPedido(pedido)}`}
      description="Registre lo que el cliente devuelve. Nuevo vuelve al almacén del pedido; averiado o incompleto, al almacén de devoluciones."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={enviar.isPending}
            onClick={() => {
              setIntento(true);
              if (valido) enviar.mutate();
            }}
          >
            Solicitar devolución ({formatNumber(total)} und)
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <table className="w-full text-sm">
          <thead className="text-left text-[12px] text-fg-muted">
            <tr>
              <th className="pb-2 font-medium">Producto</th>
              <th className="pb-2 text-right font-medium">Disponible</th>
              <th className="pb-2 pl-3 font-medium">Devuelve</th>
              <th className="pb-2 pl-3 font-medium">Condición</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lineas.map((l) => (
              <tr key={l.id_producto}>
                <td className="py-2">
                  <div>{l.producto}</div>
                  <div className="font-mono text-[12px] text-fg-muted">{l.sku}</div>
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formatNumber(l.cantidad - l.devuelto)}
                  {l.devuelto > 0 ? (
                    <div className="text-[11.5px] text-fg-muted">de {formatNumber(l.cantidad)}</div>
                  ) : null}
                </td>
                <td className="py-2 pl-3">
                  <Input
                    className="w-20"
                    inputMode="numeric"
                    aria-label={`Cantidad a devolver de ${l.sku}`}
                    value={cant[l.id_producto] ?? ''}
                    invalid={intento && errores.has(l.id_producto)}
                    onChange={(e) => setCant({ ...cant, [l.id_producto]: e.target.value })}
                  />
                  <FieldError>{intento ? errores.get(l.id_producto) : undefined}</FieldError>
                </td>
                <td className="py-2 pl-3">
                  <Select
                    aria-label={`Condición de ${l.sku}`}
                    value={cond[l.id_producto] ?? 'NUEVO'}
                    onChange={(e) => setCond({ ...cond, [l.id_producto]: e.target.value as Condicion })}
                  >
                    {CONDICIONES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {intento && total === 0 ? (
          <p className="text-[12.5px] text-danger">Indique al menos una unidad a devolver.</p>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="dev-motivo">Motivo</Label>
          <Input
            id="dev-motivo"
            maxLength={255}
            value={motivo}
            invalid={intento && !!errMotivo}
            placeholder="p. ej. Empaque roto al recibir"
            onChange={(e) => setMotivo(e.target.value)}
          />
          <FieldError>{intento ? errMotivo : undefined}</FieldError>
        </div>
      </div>
    </Dialog>
  );
}
