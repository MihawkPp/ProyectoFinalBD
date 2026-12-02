// Tipos de compras (coinciden con las respuestas de services/compras).
export type EstadoOrden = 'EMITIDA' | 'PARCIAL' | 'RECIBIDA' | 'CANCELADA';

export interface Orden {
  id_orden_compra: number;
  id_proveedor: number;
  proveedor: string | null;
  id_almacen_destino: number;
  almacen_destino: string | null;
  sede_destino: string | null;
  id_empleado: number;
  fecha_orden: string;
  fecha_estimada: string;
  estado: EstadoOrden;
  lineas: number;
  unidades_solicitadas: number;
  unidades_recibidas: number;
  total: string;
  recepciones: number;
  vencida: boolean;
  progreso: number;
}

export interface LineaOrden {
  id_producto: number;
  sku: string | null;
  producto: string | null;
  cantidad_solicitada: number;
  costo_unitario: string;
  subtotal: string;
  cantidad_recibida: number;
  cantidad_pendiente: number;
}

export interface Recepcion {
  id_recepcion: number;
  fecha_recepcion: string;
  estado: 'PARCIAL' | 'COMPLETA';
  unidades: number;
  lineas: { id_producto: number; sku: string | null; producto: string | null; cantidad_recibida: number }[];
}

export type OrdenDetalle = Omit<Orden, 'lineas' | 'recepciones'> & {
  empleado: string | null;
  lineas: LineaOrden[];
  recepciones: Recepcion[];
  recepcion_en_proceso: {
    desde: string;
    intentos: number;
    ultimo_error: string | null;
    items: { id_producto: number; cantidad: number }[];
  } | null;
};

export interface Pendiente {
  id_orden_compra: number;
  id_proveedor: number;
  proveedor: string | null;
  id_almacen_destino: number;
  almacen_destino: string | null;
  fecha_orden: string;
  fecha_estimada: string;
  estado_orden: EstadoOrden;
  id_producto: number;
  sku: string | null;
  producto: string | null;
  cantidad_solicitada: number;
  cantidad_recibida: number;
  cantidad_pendiente: number;
  vencida: boolean;
}

export const ESTADOS_ORDEN: { value: EstadoOrden; label: string }[] = [
  { value: 'EMITIDA', label: 'Emitida' },
  { value: 'PARCIAL', label: 'Parcial' },
  { value: 'RECIBIDA', label: 'Recibida' },
  { value: 'CANCELADA', label: 'Cancelada' },
];

/** Clave para el header Idempotency-Key: una por intento de envío de un formulario. */
export const nuevaClave = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
