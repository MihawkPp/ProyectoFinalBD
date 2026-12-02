// Mapa único de estados → tono semántico, para toda la aplicación.
export type Tono = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export const ESTADO_TONO: Record<string, Tono> = {
  // genéricos
  ACTIVO: 'success',
  INACTIVO: 'neutral',
  // pedidos
  PENDIENTE: 'warning',
  CONFIRMADO: 'info',
  DESPACHADO: 'accent',
  ENTREGADO: 'success',
  ANULADO: 'danger',
  // pagos
  RECHAZADO: 'danger',
  // devoluciones / transferencias
  SOLICITADA: 'warning',
  APROBADA: 'success',
  RECHAZADA: 'danger',
  DESPACHADA: 'accent',
  RECIBIDA: 'success',
  CANCELADA: 'neutral',
  // compras
  EMITIDA: 'info',
  PARCIAL: 'warning',
  COMPLETA: 'success',
  // inventario
  AGOTADO: 'danger',
  CRITICO: 'warning',
  // auditoría
  LOGIN: 'accent',
  SELECT: 'neutral',
  INSERT: 'success',
  UPDATE: 'info',
  DELETE: 'danger',
};

export const ESTADO_LABEL: Record<string, string> = {
  ACTIVO: 'Activo',
  INACTIVO: 'Inactivo',
  PENDIENTE: 'Pendiente',
  CONFIRMADO: 'Confirmado',
  DESPACHADO: 'Despachado',
  ENTREGADO: 'Entregado',
  ANULADO: 'Anulado',
  RECHAZADO: 'Rechazado',
  SOLICITADA: 'Solicitada',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  DESPACHADA: 'Despachada',
  RECIBIDA: 'Recibida',
  CANCELADA: 'Cancelada',
  EMITIDA: 'Emitida',
  PARCIAL: 'Parcial',
  COMPLETA: 'Completa',
  AGOTADO: 'Agotado',
  CRITICO: 'Crítico',
};

export function tonoDe(estado: string): Tono {
  return ESTADO_TONO[estado] ?? 'neutral';
}
