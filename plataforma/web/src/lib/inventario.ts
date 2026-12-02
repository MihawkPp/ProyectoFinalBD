// Tipos de inventarios y transferencias (coinciden con las respuestas de services/inventarios).
import { ApiError } from './api';

export type Nivel = 'AGOTADO' | 'CRITICO' | 'OK';

export interface Existencia {
  id_sede: number;
  id_almacen: number;
  id_producto: number;
  existencia_actual: number;
  stock_minimo: number;
  fecha_actualizacion: string;
  sku: string | null;
  producto: string | null;
  id_categoria: number | null;
  categoria: string | null;
  estado_producto: string | null;
  almacen: string | null;
  sede: string | null;
  nivel: Nivel;
}

export interface ResumenSede {
  id_sede: number;
  sede: string | null;
  registros: number;
  unidades: number;
  agotados: number;
  bajo_minimo: number;
}

export interface Movimiento {
  id_movimiento: number;
  fecha: string;
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE';
  cantidad: number;
  existencia_resultante: number;
  referencia: string;
  motivo: string | null;
  id_usuario: number | null;
}

export type EstadoTransferencia = 'SOLICITADA' | 'DESPACHADA' | 'RECIBIDA' | 'CANCELADA';

export interface Transferencia {
  id_transferencia: number;
  id_almacen_origen: number;
  id_almacen_destino: number;
  almacen_origen: string | null;
  almacen_destino: string | null;
  sede_origen: string | null;
  sede_destino: string | null;
  id_sede_origen: number | null;
  id_sede_destino: number | null;
  fecha_solicitud: string;
  fecha_despacho: string | null;
  fecha_recepcion: string | null;
  estado: EstadoTransferencia;
  lineas: number;
  unidades_enviadas: number;
  unidades_recibidas: number | null;
  con_diferencias: boolean;
}

export interface LineaTransferencia {
  id_producto: number;
  sku: string | null;
  producto: string | null;
  cantidad_enviada: number;
  cantidad_recibida: number | null;
  diferencia: number | null;
}

export type TransferenciaConLineas = Omit<Transferencia, 'lineas'> & {
  dias_en_transito: { hoy: number; corte: number; fecha_corte: string } | null;
  lineas: LineaTransferencia[];
};

export const ESTADOS_TRANSFERENCIA: { value: EstadoTransferencia; label: string }[] = [
  { value: 'SOLICITADA', label: 'Solicitada' },
  { value: 'DESPACHADA', label: 'Despachada' },
  { value: 'RECIBIDA', label: 'Recibida' },
  { value: 'CANCELADA', label: 'Cancelada' },
];

export const NIVEL_LABEL: Record<Nivel, string> = {
  AGOTADO: 'Agotado',
  CRITICO: 'Bajo mínimo',
  OK: 'Normal',
};

/** Mensaje legible de un error de la API (incluye el detalle de faltantes de stock si viene). */
export function mensajeError(e: unknown, porDefecto = 'No se pudo completar la operación.'): string {
  if (!(e instanceof ApiError)) return porDefecto;
  const p = e.problem;
  const extra = p.errors?.map((x) => x.mensaje).join(' · ');
  return [p.detail ?? p.title, extra].filter(Boolean).join(' — ');
}
