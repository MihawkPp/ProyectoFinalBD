// Tipos y utilidades del módulo de reportes, del tablero y del laboratorio SQL.
import { formatCOP, formatNumber } from '@empresa/shared/format';

export interface VistaInfo {
  slug: string;
  titulo: string;
  descripcion: string;
  columnas: string[];
  numericas: string[];
  filtros: Record<string, { tipo: 'int' | 'texto' | 'periodo' | 'fecha'; valores: string[] | null }>;
  busqueda: boolean;
  orden_defecto: string;
}

export interface PaginaReporte<T = Record<string, unknown>> {
  reporte: string;
  titulo: string;
  fecha_corte: string;
  columnas: string[];
  numericas: string[];
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Dashboard {
  fecha_corte: string;
  periodo: string | null;
  kpis: {
    ventas_periodo: { periodo: string; total_vendido: string; variacion_pct: string | null } | null;
    pedidos_pendientes: number | null;
    cartera_pendiente: string | null;
    productos_en_alerta: number | null;
    transferencias_en_transito: { transferencias: number; unidades: number } | null;
  };
  ventas_mensuales:
    { periodo: string; total_vendido: string; total_pedidos: number; variacion_pct: string | null }[] | null;
  ventas_por_sede: { id_sede: number; sede: string; total_vendido: string; total_pedidos: number }[] | null;
  alertas: Alerta[] | null;
  pedidos_antiguos: PedidoPendiente[] | null;
  parcial: string[];
}

export interface Alerta {
  id_sede: number;
  sede_nombre: string;
  almacen_nombre: string;
  sku: string;
  producto_nombre: string;
  existencia_actual: number;
  stock_minimo: number;
  unidades_faltantes: number;
  nivel_alerta: string;
}

export interface PedidoPendiente {
  id_sede: number;
  sede_nombre: string;
  id_pedido: number;
  cliente_nombre: string;
  vendedor_nombre: string;
  fecha_pedido: string;
  estado: string;
  total_registrado: string;
}

export interface ConsultaResumen {
  n: number;
  titulo: string;
  partes: { id: string; titulo: string }[];
  revisado: boolean;
}

export interface ResultadoParte {
  id: string;
  titulo: string;
  columnas: string[];
  numericas: string[];
  filas: Record<string, unknown>[];
  total_filas: number;
  truncado: boolean;
  duracion_ms: number;
}

export interface Ejecucion {
  n: number;
  titulo: string;
  sql: string;
  interpretacion: string;
  revisado: boolean;
  fecha_corte: string;
  resultados: ResultadoParte[];
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** '2026-10' → 'oct 2026' */
export function etiquetaPeriodo(p: string): string {
  const [a, m] = p.split('-');
  return `${MESES[Number(m) - 1] ?? m} ${a}`;
}

/** Columnas de dinero (se muestran en pesos); el resto de numéricas como cantidades. */
const DINERO =
  /(precio|valor|total_vendido|total_registrado|total_pagado|saldo|facturado|recaudado|cartera|costo|ingreso|monto|ticket)/;
export const esDinero = (col: string) =>
  DINERO.test(col) && !/^(total_pedidos|total_casos|total_compras|total_transferencias)$/.test(col);

export function formatCelda(col: string, v: unknown, numerica: boolean): string {
  if (v === null || v === undefined) return '—';
  // Años, meses e identificadores no llevan separador de miles.
  if (numerica && (/^(anio|mes|n)$/.test(col) || col.startsWith('id_'))) return String(v);
  if (numerica) return esDinero(col) ? formatCOP(v as string) : formatNumber(v as number);
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  return String(v);
}

/** 'producto_nombre' → 'Producto nombre' */
export const tituloColumna = (c: string) => {
  const s = c.replace(/_/g, ' ').replace(/^id /, 'Id ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const ETIQUETA_FILTRO: Record<string, string> = {
  id_sede: 'Sede',
  id_almacen: 'Almacén',
  id_producto: 'Id producto',
  id_proveedor: 'Id proveedor',
  id_almacen_origen: 'Almacén origen',
  id_almacen_destino: 'Almacén destino',
  categoria: 'Categoría',
  nivel_alerta: 'Nivel',
  estado: 'Estado',
  estado_pedido: 'Estado pedido',
  estado_orden: 'Estado orden',
  periodo_desde: 'Desde (mes)',
  periodo_hasta: 'Hasta (mes)',
  fecha_desde: 'Desde',
  fecha_hasta: 'Hasta',
};
