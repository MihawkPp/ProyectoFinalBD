// Esquemas Zod de compras (columnas y CHECK de db/04_compras_neon.sql).
import { z } from 'zod';
import { paginationQuery } from '@empresa/shared';

const id = z.coerce.number().int().positive().max(2_147_483_647);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato YYYY-MM-DD');
/** NUMERIC(14,2): hasta 12 enteros y 2 decimales, como texto (nunca float). */
const dinero = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(
    z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Valor no válido (hasta 2 decimales, sin separador de miles)'),
  );

export const ESTADOS_ORDEN = ['EMITIDA', 'PARCIAL', 'RECIBIDA', 'CANCELADA'] as const;

export const ordenesQuery = paginationQuery.extend({
  estado: z.enum(ESTADOS_ORDEN).optional(),
  id_proveedor: id.optional(),
  id_almacen_destino: id.optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  abiertas: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
});

export const pendientesQuery = paginationQuery.extend({
  id_proveedor: id.optional(),
  id_almacen_destino: id.optional(),
  id_producto: id.optional(),
});

export const ordenCreate = z.object({
  id_proveedor: z.number().int().positive(),
  id_almacen_destino: z.number().int().positive(),
  /** Opcional: por defecto, hoy + el mayor plazo de entrega de las líneas. */
  fecha_estimada: fecha.optional(),
  items: z
    .array(
      z.object({
        id_producto: z.number().int().positive(),
        cantidad: z.number().int().positive().max(1_000_000),
        /** Opcional: por defecto, el costo de referencia del proveedor (producto_proveedor). */
        costo_unitario: dinero.optional(),
      }),
    )
    .min(1)
    .max(200),
});
export type OrdenCreate = z.infer<typeof ordenCreate>;

export const recepcionBody = z.object({
  items: z
    .array(
      z.object({
        id_producto: z.number().int().positive(),
        cantidad_recibida: z.number().int().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(200),
});
export type RecepcionBody = z.infer<typeof recepcionBody>;

export const idParam = z.object({ id });
