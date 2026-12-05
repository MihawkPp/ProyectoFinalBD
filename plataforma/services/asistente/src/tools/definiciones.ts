// Lista CERRADA de herramientas de solo lectura. Es estática e idéntica para todos los usuarios (se cachea con el
// prompt); la autorización vive en el ejecutor y en cada servicio, nunca en estas descripciones.
// Ningún parámetro identifica al usuario, su rol o su sede: eso sale siempre del token verificado.
// Los esquemas van en JSON Schema estándar (parametersJsonSchema). Son una guía para el modelo: la validación real
// la hace el ejecutor con zod .strict().
import type { FunctionDeclaration } from '@google/genai';

export const NOMBRES_HERRAMIENTAS = [
  'buscar_productos',
  'consultar_existencias',
  'consultar_transferencias',
  'consultar_ordenes_compra',
  'consultar_pedidos',
] as const;
export type NombreHerramienta = (typeof NOMBRES_HERRAMIENTAS)[number];

/** Mensaje del evento `status` (sin parámetros). */
export const ESTADO_HERRAMIENTA: Record<NombreHerramienta, string> = {
  buscar_productos: 'Buscando productos…',
  consultar_existencias: 'Consultando existencias…',
  consultar_transferencias: 'Consultando transferencias…',
  consultar_ordenes_compra: 'Consultando órdenes de compra…',
  consultar_pedidos: 'Consultando pedidos…',
};

const texto = (descripcion: string, maxLength = 60) => ({
  type: 'string',
  maxLength,
  description: descripcion,
});
const fecha = (descripcion: string) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: `${descripcion} (AAAA-MM-DD)`,
});
const sede = texto(
  'Nombre o código de una sede, p. ej. "Norte", "Sede Sur", "Centro de Distribucion" o "2".',
);

export const HERRAMIENTAS: FunctionDeclaration[] = [
  {
    name: 'buscar_productos',
    description:
      'Busca productos del catálogo por SKU o nombre y/o categoría. Devuelve SKU, nombre, categoría, unidad, precio de lista y estado (máximo 20).',
    parametersJsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        texto: texto('Parte del SKU o del nombre del producto.'),
        categoria: texto('Nombre de la categoría.'),
        estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'] },
      },
    },
  },
  {
    name: 'consultar_existencias',
    description:
      'Existencias de inventario por almacén y producto (modo "detalle") o totales por sede (modo "resumen"), con nivel de alerta OK, CRITICO (bajo mínimo) o AGOTADO. Solo para roles con acceso a Inventario.',
    parametersJsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        modo: { type: 'string', enum: ['detalle', 'resumen'] },
        producto: texto('Parte del SKU o del nombre del producto.'),
        sede,
        almacen: texto('Nombre del almacén.'),
        alerta: { type: 'string', enum: ['bajo_minimo', 'agotado'] },
      },
    },
  },
  {
    name: 'consultar_transferencias',
    description:
      'Transferencias de mercancía entre almacenes: una por número, las que están en tránsito, o un listado filtrado por estado, sede de origen/destino y fechas de solicitud. Solo para roles con acceso a Inventario.',
    parametersJsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        numero: {
          type: 'string',
          pattern: '^#?\\d{1,9}$',
          description: 'Número de la transferencia, p. ej. "#25".',
        },
        en_transito: { type: 'boolean', description: 'true: solo las despachadas que aún no se reciben.' },
        estado: { type: 'string', enum: ['SOLICITADA', 'DESPACHADA', 'RECIBIDA', 'CANCELADA'] },
        sede_origen: sede,
        sede_destino: sede,
        desde: fecha('Fecha de solicitud desde'),
        hasta: fecha('Fecha de solicitud hasta'),
      },
    },
  },
  {
    name: 'consultar_ordenes_compra',
    description:
      'Órdenes de compra a proveedores: una por número, un listado filtrado (estado, vencidas, proveedor, almacén destino, fechas) o, en modo "pendientes", las líneas con unidades por recibir. Solo para roles con acceso a Compras.',
    parametersJsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        numero: {
          type: 'string',
          pattern: '^(OC-?)?\\d{1,9}$',
          description: 'Número de la orden, p. ej. "OC-12".',
        },
        modo: { type: 'string', enum: ['ordenes', 'pendientes'] },
        estado: { type: 'string', enum: ['EMITIDA', 'PARCIAL', 'RECIBIDA', 'CANCELADA', 'ABIERTAS'] },
        vencidas: {
          type: 'boolean',
          description: 'true: solo órdenes abiertas con la entrega estimada vencida.',
        },
        proveedor: texto('Parte de la razón social del proveedor.'),
        almacen_destino: texto('Nombre del almacén destino.'),
        producto: texto('Modo "pendientes": parte del SKU o del nombre del producto.'),
        desde: fecha('Fecha de la orden desde'),
        hasta: fecha('Fecha de la orden hasta'),
      },
    },
  },
  {
    name: 'consultar_pedidos',
    description:
      'Pedidos de venta: uno por número (PV-<sede>-<número>, con productos y pagos) o un listado filtrado por sede, almacén, estado, abiertos, con saldo y fechas. No incluye datos de clientes. Solo para roles con acceso a Ventas.',
    parametersJsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        numero: {
          type: 'string',
          pattern: '^(PV-?)?\\d{1,5}-\\d{1,15}$',
          description: 'Número visible del pedido, p. ej. "PV-2-15".',
        },
        sede,
        almacen: texto('Nombre del almacén.'),
        estado: { type: 'string', enum: ['PENDIENTE', 'CONFIRMADO', 'DESPACHADO', 'ENTREGADO', 'ANULADO'] },
        abiertos: { type: 'boolean', description: 'true: pendientes, confirmados o despachados.' },
        con_saldo: { type: 'boolean', description: 'true: solo pedidos con saldo por cobrar.' },
        desde: fecha('Fecha del pedido desde'),
        hasta: fecha('Fecha del pedido hasta'),
      },
    },
  },
];
