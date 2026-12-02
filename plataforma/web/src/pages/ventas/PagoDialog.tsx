// Registrar un pago: queda PENDIENTE hasta confirmarlo. El servidor rechaza sobrepagos (confirmado + pendiente).
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatCOP } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { mensajeError } from '@/lib/inventario';
import { nuevaClave } from '@/lib/compras';
import { MEDIOS_PAGO, numeroPedido, type MedioPago, type Pago, type PedidoDetalle } from '@/lib/ventas';

const DINERO = /^\d{1,12}(\.\d{1,2})?$/;

export function PagoDialog({
  pedido,
  maximo,
  open,
  onClose,
  onDone,
}: {
  pedido: PedidoDetalle;
  maximo: number;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [valor, setValor] = useState('');
  const [medio, setMedio] = useState<MedioPago>('EFECTIVO');
  const [confirmar, setConfirmar] = useState(true);
  const [intento, setIntento] = useState(false);
  // Una clave por apertura y por contenido: reenviar lo mismo no duplica el pago.
  const claves = useRef(new Map<string, string>());

  useEffect(() => {
    if (open) {
      setValor(String(maximo));
      setMedio('EFECTIVO');
      setConfirmar(true);
      setIntento(false);
      claves.current.clear();
    }
  }, [open, maximo]);

  const error = !DINERO.test(valor.trim())
    ? 'Valor sin separador de miles (p. ej. 150000 o 150000.50)'
    : Number(valor) <= 0
      ? 'Debe ser mayor que 0'
      : Number(valor) > maximo
        ? `Máximo ${formatCOP(maximo)}`
        : undefined;

  const enviar = useMutation({
    mutationFn: async () => {
      const body = { valor: valor.trim(), medio_pago: medio };
      const firma = JSON.stringify(body);
      let clave = claves.current.get(firma);
      if (!clave) claves.current.set(firma, (clave = nuevaClave()));
      const base = `/ventas/pedidos/${pedido.id_sede}/${pedido.id_pedido}`;
      const pago = await api<Pago>(`${base}/pagos`, { method: 'POST', idempotencyKey: clave, body });
      if (confirmar && pago.estado === 'PENDIENTE')
        return api<Pago>(`/ventas/pagos/${pago.id_sede}/${pago.id_pago}/confirmar`, {
          method: 'POST',
          body: {},
        });
      return pago;
    },
    onSuccess: (p) => {
      toast.success(
        `Pago de ${formatCOP(p.valor)} ${p.estado === 'CONFIRMADO' ? 'confirmado' : 'registrado (pendiente)'}`,
      );
      onDone();
    },
    onError: (e) => toast.error(mensajeError(e), { duration: 10_000 }),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Registrar pago · ${numeroPedido(pedido)}`}
      description={`Saldo disponible para pagos: ${formatCOP(maximo)} (descontando pagos por confirmar).`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={enviar.isPending}
            onClick={() => {
              setIntento(true);
              if (!error) enviar.mutate();
            }}
          >
            {confirmar ? 'Registrar y confirmar' : 'Registrar pendiente'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pago-valor">Valor (COP)</Label>
          <Input
            id="pago-valor"
            inputMode="decimal"
            value={valor}
            invalid={intento && !!error}
            onChange={(e) => setValor(e.target.value)}
          />
          <FieldError>{intento ? error : undefined}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pago-medio">Medio de pago</Label>
          <Select id="pago-medio" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
            {MEDIOS_PAGO.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-accent)]"
            checked={confirmar}
            onChange={(e) => setConfirmar(e.target.checked)}
          />
          <span>
            Confirmar de inmediato
            <span className="block text-[12px] text-fg-muted">
              Desmárquelo si el pago aún no se ha verificado (p. ej. una transferencia en camino): queda
              PENDIENTE.
            </span>
          </span>
        </label>
      </div>
    </Dialog>
  );
}
