// Esquemas Zod de catálogo. Los dominios (enums) salen de los CHECK de db/01_catalogo_neon.sql.
import { z } from 'zod';
import { paginationQuery } from '@empresa/shared';

export const ESTADOS = ['ACTIVO', 'INACTIVO'] as const;
export const TIPOS_SEDE = ['COMERCIAL', 'DISTRIBUCION'] as const;
export const TIPOS_ALMACEN = ['PRINCIPAL', 'MAYORISTA', 'DEVOLUCIONES', 'EXHIBICION', 'BODEGA'] as const;
export const UNIDADES = ['UND', 'KG', 'LT', 'CAJA'] as const;
export const TIPOS_DOCUMENTO = ['CC', 'CE', 'NIT', 'PASAPORTE'] as const;

const estado = z.enum(ESTADOS);
const texto = (min: number, max: number) => z.string().trim().min(min).max(max);
const correo = z.string().trim().toLowerCase().email('correo inválido').max(120);
const telefono = z
  .string()
  .trim()
  .min(7)
  .max(30)
  .regex(/^[0-9+() -]+$/, 'solo números, espacios, +, ( ) y -');
const id = z.coerce.number().int().positive().max(2_147_483_647);

/** Dinero como texto decimal (NUMERIC(14,2)): nunca float. */
export const dinero = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'valor con máximo 12 enteros y 2 decimales');
const dineroPositivo = dinero.refine((v) => /[1-9]/.test(v), 'debe ser mayor que cero');

const sinCambios = (v: object) => Object.values(v).some((x) => x !== undefined);

/** Al crear, estado es opcional y vale ACTIVO. Las actualizaciones parten del esquema base sin default,
 *  para que un PATCH parcial nunca reactive un registro INACTIVO sin pedirlo. */
const alCrear = <T extends z.ZodRawShape & { estado: typeof estado }>(base: z.ZodObject<T>) =>
  base.extend({ estado: estado.default('ACTIVO') });

export const idParam = z.object({ id });
export const ppParams = z.object({ idProducto: id, idProveedor: id });
export const idsBody = z.object({ ids: z.array(id).min(1).max(500) });

// ---------- sedes ----------
export const sedesQuery = paginationQuery.extend({
  estado: estado.optional(),
  tipo_sede: z.enum(TIPOS_SEDE).optional(),
  ciudad: z.string().trim().max(100).optional(),
});
const sedeBase = z.object({
  id_sede: z.number().int().min(1).max(32767),
  nombre: texto(3, 100),
  ciudad: texto(2, 100),
  direccion: texto(3, 200),
  tipo_sede: z.enum(TIPOS_SEDE),
  estado,
});
export const sedeCreate = alCrear(sedeBase);
export const sedeUpdate = sedeBase.omit({ id_sede: true }).partial().refine(sinCambios, 'Sin cambios');

// ---------- almacenes ----------
export const almacenesQuery = paginationQuery.extend({
  id_sede: id.optional(),
  tipo_almacen: z.enum(TIPOS_ALMACEN).optional(),
  estado: estado.optional(),
});
const almacenBase = z.object({
  id_sede: z.number().int().min(1).max(32767),
  nombre: texto(3, 100),
  tipo_almacen: z.enum(TIPOS_ALMACEN),
  estado,
});
/** La sede de un almacén no cambia: inventarios está particionado por (id_sede, id_almacen). */
export const almacenCreate = alCrear(almacenBase);
export const almacenUpdate = almacenBase.omit({ id_sede: true }).partial().refine(sinCambios, 'Sin cambios');

// ---------- categorías ----------
export const categoriasQuery = paginationQuery.extend({ estado: estado.optional() });
const categoriaBase = z.object({
  nombre: texto(3, 100),
  descripcion: texto(3, 255),
  estado,
});
export const categoriaCreate = alCrear(categoriaBase);
export const categoriaUpdate = categoriaBase.partial().refine(sinCambios, 'Sin cambios');

// ---------- productos ----------
export const productosQuery = paginationQuery.extend({
  id_categoria: id.optional(),
  estado: estado.optional(),
  unidad_medida: z.enum(UNIDADES).optional(),
});
const productoBase = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .min(3)
    .max(50)
    .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'letras, números y guiones'),
  nombre: texto(3, 120),
  id_categoria: z.number().int().positive(),
  unidad_medida: z.enum(UNIDADES),
  precio_lista: dineroPositivo,
  estado,
});
/** El SKU es la clave de negocio: no se edita (otros sistemas lo imprimen en documentos). */
export const productoCreate = alCrear(productoBase);
export const productoUpdate = productoBase.omit({ sku: true }).partial().refine(sinCambios, 'Sin cambios');

// ---------- proveedores ----------
export const proveedoresQuery = paginationQuery.extend({
  estado: estado.optional(),
  ciudad: z.string().trim().max(100).optional(),
});
const proveedorBase = z.object({
  identificacion: texto(3, 20),
  razon_social: texto(3, 150),
  ciudad: texto(2, 100),
  correo,
  telefono,
  estado,
});
export const proveedorCreate = alCrear(proveedorBase);
export const proveedorUpdate = proveedorBase
  .omit({ identificacion: true })
  .partial()
  .refine(sinCambios, 'Sin cambios');

// ---------- producto_proveedor ----------
export const productoProveedorCreate = z.object({
  id_producto: z.number().int().positive(),
  id_proveedor: z.number().int().positive(),
  costo_referencia: dinero,
  plazo_entrega_dias: z.number().int().min(1).max(365),
});
export const productoProveedorUpdate = productoProveedorCreate
  .pick({ costo_referencia: true, plazo_entrega_dias: true })
  .partial()
  .refine(sinCambios, 'Sin cambios');

// ---------- clientes ----------
export const clientesQuery = paginationQuery.extend({
  estado: estado.optional(),
  tipo_documento: z.enum(TIPOS_DOCUMENTO).optional(),
});
const clienteBase = z.object({
  tipo_documento: z.enum(TIPOS_DOCUMENTO),
  num_documento: z
    .string()
    .trim()
    .min(4)
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, 'letras, números y guiones'),
  nombre_completo: texto(3, 150),
  correo,
  telefono,
  estado,
});
export const clienteCreate = alCrear(clienteBase);
export const clienteUpdate = clienteBase
  .omit({ tipo_documento: true, num_documento: true })
  .partial()
  .refine(sinCambios, 'Sin cambios');

// ---------- internas ----------
export const almacenesInternalQuery = z.object({
  tipo: z.enum(TIPOS_ALMACEN).optional(),
  id_sede: id.optional(),
  estado: estado.optional(),
});
export const costosBody = z.object({ id_proveedor: id, ids: z.array(id).min(1).max(500) });
