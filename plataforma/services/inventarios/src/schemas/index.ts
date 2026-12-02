// Esquemas Zod de inventarios (columnas y CHECK de db/03_inventarios_neon.sql y db/09_app_tables.sql).
import { z } from 'zod';
import { paginationQuery } from '@empresa/shared';

const id = z.coerce.number().int().positive().max(2_147_483_647);
const cantidad = z.number().int().positive().max(1_000_000);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato YYYY-MM-DD');
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();

export const ESTADOS_TRANSFERENCIA = ['SOLICITADA', 'DESPACHADA', 'RECIBIDA', 'CANCELADA'] as const;

export const inventariosQuery = paginationQuery.extend({
  id_sede: id.optional(),
  id_almacen: id.optional(),
  id_producto: id.optional(),
  id_categoria: id.optional(),
  bajoMinimo: bool,
  agotado: bool,
});

export const ajusteBody = z.object({
  id_almacen: z.number().int().positive(),
  id_producto: z.number().int().positive(),
  /** Existencia contada físicamente: el ajuste es la diferencia con la registrada. */
  existencia_nueva: z.number().int().min(0).max(10_000_000),
  motivo: z.string().trim().min(5, 'Explique el motivo (mínimo 5 caracteres)').max(255),
});

export const kardexParams = z.object({ idAlmacen: id, idProducto: id });
export const kardexQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});

export const movimientoItem = z.object({
  id_almacen: z.number().int().positive(),
  id_producto: z.number().int().positive(),
  cantidad,
});

export const movimientosBody = z.object({
  tipo: z.enum(['ENTRADA', 'SALIDA']),
  items: z.array(movimientoItem).min(1).max(500),
  referencia: z.string().trim().min(3).max(100),
  idempotencyKey: z.string().trim().min(8).max(200),
  id_usuario: z.number().int().positive().optional(),
});
export type MovimientosBody = z.infer<typeof movimientosBody>;

export const existenciasBody = z.object({
  id_almacen: z.number().int().positive(),
  ids: z.array(z.number().int().positive()).min(1).max(500),
});

export const transferenciasQuery = paginationQuery.extend({
  estado: z.enum(ESTADOS_TRANSFERENCIA).optional(),
  id_sede: id.optional(),
  id_almacen_origen: id.optional(),
  id_almacen_destino: id.optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
});

export const transferenciaCreate = z
  .object({
    id_almacen_origen: z.number().int().positive(),
    id_almacen_destino: z.number().int().positive(),
    items: z
      .array(z.object({ id_producto: z.number().int().positive(), cantidad }))
      .min(1)
      .max(200),
  })
  .refine((v) => v.id_almacen_origen !== v.id_almacen_destino, {
    message: 'El origen y el destino deben ser almacenes distintos',
    path: ['id_almacen_destino'],
  });

export const recibirBody = z.object({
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

export const idParam = z.object({ id });
