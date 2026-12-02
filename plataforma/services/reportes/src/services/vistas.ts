// Catálogo fijo de las 10 vistas de reportes: nombre de vista, columnas, filtros y búsqueda permitidos.
// Nada de lo que llega en la URL se interpola en SQL: solo se eligen entradas de estas listas blancas.

export type TipoFiltro = 'int' | 'texto' | 'periodo' | 'fecha';

export interface Filtro {
  /** Columna de la vista (fija). */
  columna: string;
  tipo: TipoFiltro;
  /** '=' por defecto; '>=' / '<=' para rangos. */
  op?: '=' | '>=' | '<=';
  /** Valores admitidos (filtros de texto tipo enumeración). */
  valores?: readonly string[];
}

export interface Vista {
  slug: string;
  vista: string;
  titulo: string;
  descripcion: string;
  columnas: readonly string[];
  /** Columnas numéricas (para CSV y para el cliente). */
  numericas: readonly string[];
  filtros: Readonly<Record<string, Filtro>>;
  /** Columnas de texto donde busca `q` (ILIKE). */
  busqueda: readonly string[];
  ordenDefecto: string;
  desempate: string;
}

const sede: Record<string, Filtro> = { id_sede: { columna: 'id_sede', tipo: 'int' } };
const almacen: Record<string, Filtro> = { id_almacen: { columna: 'id_almacen', tipo: 'int' } };
const producto: Record<string, Filtro> = { id_producto: { columna: 'id_producto', tipo: 'int' } };

const BASE_INV = [
  'id_sede',
  'sede_nombre',
  'id_almacen',
  'almacen_nombre',
  'id_producto',
  'sku',
  'producto_nombre',
  'categoria_nombre',
  'existencia_actual',
  'stock_minimo',
] as const;

export const VISTAS: readonly Vista[] = [
  {
    slug: 'inventario-por-sede',
    vista: 'vista_inventario_por_sede',
    titulo: 'Inventario por sede',
    descripcion: 'Existencias por almacén y producto, valorizadas a precio de lista.',
    columnas: [...BASE_INV, 'precio_lista', 'valor_inventario'],
    numericas: ['existencia_actual', 'stock_minimo', 'precio_lista', 'valor_inventario'],
    filtros: { ...sede, ...almacen, ...producto, categoria: { columna: 'categoria_nombre', tipo: 'texto' } },
    busqueda: ['sku', 'producto_nombre'],
    ordenDefecto: '-valor_inventario',
    desempate: 'id_almacen, id_producto',
  },
  {
    slug: 'alertas-reabastecimiento',
    vista: 'vista_alertas_reabastecimiento',
    titulo: 'Alertas de reabastecimiento',
    descripcion: 'Productos agotados o por debajo del stock mínimo.',
    columnas: [...BASE_INV, 'unidades_faltantes', 'nivel_alerta'],
    numericas: ['existencia_actual', 'stock_minimo', 'unidades_faltantes'],
    filtros: {
      ...sede,
      ...almacen,
      nivel_alerta: { columna: 'nivel_alerta', tipo: 'texto', valores: ['AGOTADO', 'CRITICO'] },
    },
    busqueda: ['sku', 'producto_nombre'],
    ordenDefecto: '-unidades_faltantes',
    desempate: 'id_almacen, id_producto',
  },
  {
    slug: 'productos-sin-inventario',
    vista: 'vista_productos_sin_inventario',
    titulo: 'Productos sin inventario',
    descripcion: 'Productos activos que no tienen registro de inventario en una sede.',
    columnas: ['id_sede', 'sede_nombre', 'id_producto', 'sku', 'producto_nombre', 'categoria_nombre'],
    numericas: [],
    filtros: { ...sede },
    busqueda: ['sku', 'producto_nombre'],
    ordenDefecto: 'id_sede',
    desempate: 'id_sede, id_producto',
  },
  {
    slug: 'ventas-mensuales',
    vista: 'vista_ventas_mensuales_por_sede',
    titulo: 'Ventas mensuales por sede',
    descripcion: 'Pedidos confirmados, despachados o entregados por mes y sede.',
    columnas: [
      'id_sede',
      'sede_nombre',
      'anio',
      'mes',
      'periodo',
      'total_pedidos',
      'unidades_vendidas',
      'total_vendido',
    ],
    numericas: ['anio', 'mes', 'total_pedidos', 'unidades_vendidas', 'total_vendido'],
    filtros: {
      ...sede,
      periodo_desde: { columna: 'periodo', tipo: 'periodo', op: '>=' },
      periodo_hasta: { columna: 'periodo', tipo: 'periodo', op: '<=' },
    },
    busqueda: [],
    ordenDefecto: '-periodo',
    desempate: 'id_sede',
  },
  {
    slug: 'pedidos-pendientes',
    vista: 'vista_pedidos_pendientes',
    titulo: 'Pedidos pendientes',
    descripcion: 'Pedidos en estado PENDIENTE o CONFIRMADO (aún sin despachar).',
    columnas: [
      'id_sede',
      'sede_nombre',
      'id_pedido',
      'id_almacen',
      'almacen_nombre',
      'id_cliente',
      'cliente_nombre',
      'id_empleado',
      'vendedor_nombre',
      'fecha_pedido',
      'estado',
      'total_registrado',
    ],
    numericas: ['total_registrado'],
    filtros: {
      ...sede,
      ...almacen,
      estado: { columna: 'estado', tipo: 'texto', valores: ['PENDIENTE', 'CONFIRMADO'] },
      fecha_desde: { columna: 'fecha_pedido', tipo: 'fecha', op: '>=' },
      fecha_hasta: { columna: 'fecha_pedido', tipo: 'fecha', op: '<=' },
    },
    busqueda: ['cliente_nombre', 'vendedor_nombre'],
    ordenDefecto: 'fecha_pedido',
    desempate: 'id_sede, id_pedido',
  },
  {
    slug: 'saldos-pendientes',
    vista: 'vista_saldos_pendientes',
    titulo: 'Saldos pendientes (cartera)',
    descripcion: 'Pedidos con saldo por cobrar: total registrado menos pagos aprobados.',
    columnas: [
      'id_sede',
      'id_pedido',
      'fecha_pedido',
      'estado_pedido',
      'total_registrado',
      'total_pagado',
      'saldo_pendiente',
    ],
    numericas: ['total_registrado', 'total_pagado', 'saldo_pendiente'],
    filtros: {
      ...sede,
      estado_pedido: {
        columna: 'estado_pedido',
        tipo: 'texto',
        valores: ['PENDIENTE', 'CONFIRMADO', 'DESPACHADO', 'ENTREGADO'],
      },
      fecha_desde: { columna: 'fecha_pedido', tipo: 'fecha', op: '>=' },
      fecha_hasta: { columna: 'fecha_pedido', tipo: 'fecha', op: '<=' },
    },
    busqueda: [],
    ordenDefecto: '-saldo_pendiente',
    desempate: 'id_sede, id_pedido',
  },
  {
    slug: 'compras-pendientes',
    vista: 'vista_compras_pendientes',
    titulo: 'Compras pendientes',
    descripcion: 'Líneas de órdenes de compra con unidades por recibir.',
    columnas: [
      'id_orden_compra',
      'id_proveedor',
      'proveedor_nombre',
      'id_almacen_destino',
      'almacen_destino',
      'fecha_orden',
      'fecha_estimada',
      'estado_orden',
      'id_producto',
      'producto_nombre',
      'cantidad_solicitada',
      'cantidad_recibida',
      'cantidad_pendiente',
    ],
    numericas: ['cantidad_solicitada', 'cantidad_recibida', 'cantidad_pendiente'],
    filtros: {
      id_proveedor: { columna: 'id_proveedor', tipo: 'int' },
      id_almacen: { columna: 'id_almacen_destino', tipo: 'int' },
      ...producto,
      estado_orden: { columna: 'estado_orden', tipo: 'texto', valores: ['EMITIDA', 'PARCIAL'] },
    },
    busqueda: ['proveedor_nombre', 'producto_nombre'],
    ordenDefecto: 'fecha_estimada',
    desempate: 'id_orden_compra, id_producto',
  },
  {
    slug: 'transferencias-en-transito',
    vista: 'vista_transferencias_en_transito',
    titulo: 'Transferencias en tránsito',
    descripcion: 'Transferencias despachadas que aún no se reciben en destino.',
    columnas: [
      'id_transferencia',
      'id_almacen_origen',
      'almacen_origen',
      'sede_origen',
      'id_almacen_destino',
      'almacen_destino',
      'sede_destino',
      'fecha_solicitud',
      'fecha_despacho',
      'id_producto',
      'sku',
      'producto_nombre',
      'cantidad_enviada',
      'dias_en_transito',
    ],
    numericas: ['cantidad_enviada', 'dias_en_transito'],
    filtros: {
      id_almacen_origen: { columna: 'id_almacen_origen', tipo: 'int' },
      id_almacen_destino: { columna: 'id_almacen_destino', tipo: 'int' },
      ...producto,
    },
    busqueda: ['sku', 'producto_nombre'],
    ordenDefecto: '-dias_en_transito',
    desempate: 'id_transferencia, id_producto',
  },
  {
    slug: 'devoluciones-por-producto',
    vista: 'vista_devoluciones_por_producto',
    titulo: 'Devoluciones por producto',
    descripcion: 'Casos y unidades devueltas por producto, según condición.',
    columnas: [
      'id_producto',
      'sku',
      'producto_nombre',
      'categoria_nombre',
      'total_casos',
      'unidades_devueltas',
      'casos_averiado',
      'casos_nuevo',
    ],
    numericas: ['total_casos', 'unidades_devueltas', 'casos_averiado', 'casos_nuevo'],
    filtros: { ...producto, categoria: { columna: 'categoria_nombre', tipo: 'texto' } },
    busqueda: ['sku', 'producto_nombre'],
    ordenDefecto: '-unidades_devueltas',
    desempate: 'id_producto',
  },
  {
    slug: 'corporativo',
    vista: 'vista_reporte_corporativo',
    titulo: 'Reporte corporativo',
    descripcion: 'Indicadores consolidados por sede: inventario, ventas, compras, cartera y devoluciones.',
    columnas: [
      'id_sede',
      'sede_nombre',
      'ciudad',
      'tipo_sede',
      'productos_activos',
      'stock_total_unidades',
      'pedidos_confirmados',
      'total_facturado',
      'pedidos_pendientes',
      'total_compras',
      'total_transferencias',
      'total_recaudado',
      'cartera_pendiente',
      'casos_devolucion',
    ],
    numericas: [
      'productos_activos',
      'stock_total_unidades',
      'pedidos_confirmados',
      'total_facturado',
      'pedidos_pendientes',
      'total_compras',
      'total_transferencias',
      'total_recaudado',
      'cartera_pendiente',
      'casos_devolucion',
    ],
    filtros: { ...sede },
    busqueda: ['sede_nombre', 'ciudad'],
    ordenDefecto: 'id_sede',
    desempate: 'id_sede',
  },
];

export const VISTA_POR_SLUG: ReadonlyMap<string, Vista> = new Map(VISTAS.map((v) => [v.slug, v]));
