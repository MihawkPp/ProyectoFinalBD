// Esquemas Zod de ventas (columnas y CHECK de db/05_ventas_neon.sql).
import { z } from 'zod';
import { paginationQuery } from '@empresa/shared';

const id = z.coerce.number().int().positive().max(2_147_483_647);
const idLargo = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const sede = z.coerce.number().int().min(1).max(32_767);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato YYYY-MM-DD');
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();
/** NUMERIC(14,2) > 0: hasta 12 enteros y 2 decimales, como texto (nunca float). */
const dinero = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(
    z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Valor no válido (hasta 2 decimales, sin separador de miles)'),
  );

export const ESTADOS_PEDIDO = ['PENDIENTE', 'CONFIRMADO', 'DESPACHADO', 'ENTREGADO', 'ANULADO'] as const;
export const ESTADOS_PAGO = ['PENDIENTE', 'CONFIRMADO', 'RECHAZADO'] as const;
export const MEDIOS_PAGO = ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'PSE'] as const;
export const ESTADOS_DEVOLUCION = ['SOLICITADA', 'APROBADA', 'RECHAZADA'] as const;
export const CONDICIONES = ['NUEVO', 'AVERIADO', 'INCOMPLETO'] as const;

export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];
export type Condicion = (typeof CONDICIONES)[number];

export const pedidosQuery = paginationQuery.extend({
  id_sede: sede.optional(),
  estado: z.enum(ESTADOS_PEDIDO).optional(),
  id_cliente: id.optional(),
  id_almacen: id.optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  con_saldo: bool,
  abiertos: bool,
});
export type PedidosQuery = z.infer<typeof pedidosQuery>;

export const disponibilidadQuery = z.object({
  id_almacen: id,
  /** Ids separados por coma (p. ej. `1,2,3`). */
  ids: z
    .string()
    .regex(/^\d+(,\d+){0,99}$/, 'Lista de ids separada por comas')
    .transform((s) => [...new Set(s.split(',').map(Number))]),
});

export const pedidoCreate = z.object({
  /** Solo ADMINISTRADOR: si se omite, la sede es la del almacén. VENDEDOR: siempre la de su token. */
  id_sede: sede.optional(),
  id_almacen: id,
  id_cliente: id,
  items: z
    .array(
      z.object({
        id_producto: id,
        cantidad: z.number().int().positive().max(1_000_000),
      }),
    )
    .min(1)
    .max(100),
});
export type PedidoCreate = z.infer<typeof pedidoCreate>;

export const pedidoParams = z.object({ idSede: sede, idPedido: idLargo });
export const pagoParams = z.object({ idSede: sede, idPago: idLargo });
export const idParam = z.object({ id });

export const pagoCreate = z.object({
  valor: dinero,
  medio_pago: z.enum(MEDIOS_PAGO),
});
export type PagoCreate = z.infer<typeof pagoCreate>;

export const devolucionesQuery = paginationQuery.extend({
  id_sede: sede.optional(),
  estado: z.enum(ESTADOS_DEVOLUCION).optional(),
  id_pedido: idLargo.optional(),
});
export type DevolucionesQuery = z.infer<typeof devolucionesQuery>;

export const devolucionCreate = z.object({
  motivo: z.string().trim().min(1, 'El motivo es obligatorio').max(255),
  items: z
    .array(
      z.object({
        id_producto: id,
        cantidad: z.number().int().positive().max(1_000_000),
        condicion_producto: z.enum(CONDICIONES),
      }),
    )
    .min(1)
    .max(100),
});
export type DevolucionCreate = z.infer<typeof devolucionCreate>;
