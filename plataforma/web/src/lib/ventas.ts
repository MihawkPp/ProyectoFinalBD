// Tipos de ventas (coinciden con las respuestas de services/ventas).
export type EstadoPedido = 'PENDIENTE' | 'CONFIRMADO' | 'DESPACHADO' | 'ENTREGADO' | 'ANULADO';
export type EstadoPago = 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';
export type MedioPago = 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA' | 'PSE';
export type EstadoDevolucion = 'SOLICITADA' | 'APROBADA' | 'RECHAZADA';
export type Condicion = 'NUEVO' | 'AVERIADO' | 'INCOMPLETO';

export interface Pedido {
  id_sede: number;
  id_pedido: number;
  id_almacen: number;
  almacen: string | null;
  sede: string | null;
  id_cliente: number;
  cliente: string | null;
  documento_cliente: string | null;
  id_empleado: number;
  fecha_pedido: string;
  estado: EstadoPedido;
  total: string;
  pagado: string;
  pagos_pendientes: string;
  saldo: string;
  lineas: number;
  unidades: number;
}

export interface LineaPedido {
  id_producto: number;
  sku: string | null;
  producto: string | null;
  cantidad: number;
  precio_unitario: string;
  subtotal: string;
  devuelto: number;
}

export interface Pago {
  id_sede: number;
  id_pago: number;
  id_pedido: number;
  fecha_pago: string;
  valor: string;
  medio_pago: MedioPago;
  estado: EstadoPago;
}

export interface Devolucion {
  id_devolucion: number;
  id_sede: number;
  sede?: string | null;
  id_pedido: number;
  fecha_solicitud: string;
  motivo: string;
  estado: EstadoDevolucion;
  lineas: {
    id_producto: number;
    sku: string | null;
    producto: string | null;
    cantidad: number;
    condicion_producto: Condicion;
  }[];
  unidades: number;
  aprobacion_pendiente?: { desde: string; intentos: number } | null;
}

export type PedidoDetalle = Omit<Pedido, 'lineas'> & {
  vendedor: string | null;
  lineas: LineaPedido[];
  pagos: Pago[];
  devoluciones: Devolucion[];
  despacho_pendiente: { desde: string; intentos: number } | null;
};

export interface Disponibilidad {
  id_almacen: number;
  id_sede: number;
  productos: {
    id_producto: number;
    sku: string | null;
    producto: string | null;
    precio_lista: string | null;
    estado: string | null;
    existencia_actual: number;
  }[];
}

export const ESTADOS_PEDIDO: { value: EstadoPedido; label: string }[] = [
  { value: 'PENDIENTE', label: 'Pendiente' },
  { value: 'CONFIRMADO', label: 'Confirmado' },
  { value: 'DESPACHADO', label: 'Despachado' },
  { value: 'ENTREGADO', label: 'Entregado' },
  { value: 'ANULADO', label: 'Anulado' },
];

export const MEDIOS_PAGO: { value: MedioPago; label: string }[] = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'TARJETA', label: 'Tarjeta' },
  { value: 'TRANSFERENCIA', label: 'Transferencia' },
  { value: 'PSE', label: 'PSE' },
];

export const CONDICIONES: { value: Condicion; label: string; ayuda: string }[] = [
  { value: 'NUEVO', label: 'Nuevo', ayuda: 'Vuelve al almacén del pedido' },
  { value: 'AVERIADO', label: 'Averiado', ayuda: 'Va al almacén de devoluciones' },
  { value: 'INCOMPLETO', label: 'Incompleto', ayuda: 'Va al almacén de devoluciones' },
];

export const ESTADOS_DEVOLUCION: { value: EstadoDevolucion; label: string }[] = [
  { value: 'SOLICITADA', label: 'Solicitada' },
  { value: 'APROBADA', label: 'Aprobada' },
  { value: 'RECHAZADA', label: 'Rechazada' },
];

/** Línea de tiempo del pedido (ANULADO se muestra aparte). */
export const FLUJO_PEDIDO: EstadoPedido[] = ['PENDIENTE', 'CONFIRMADO', 'DESPACHADO', 'ENTREGADO'];

/** Número visible del pedido: la sede forma parte de la clave. */
export const numeroPedido = (p: { id_sede: number; id_pedido: number }) => `PV-${p.id_sede}-${p.id_pedido}`;
export const clavePedido = (p: { id_sede: number; id_pedido: number }) => `${p.id_sede}-${p.id_pedido}`;
export const desdeClave = (k: string) => {
  const [s, p] = k.split('-').map(Number);
  return s && p ? { id_sede: s, id_pedido: p } : null;
};
