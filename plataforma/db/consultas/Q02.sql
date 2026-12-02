-- Q02: Alertas de reabastecimiento (bajo minimo o agotado)
SELECT sede_nombre, sku, producto_nombre, categoria_nombre, almacen_nombre,
  existencia_actual, stock_minimo, unidades_faltantes, nivel_alerta
FROM vista_alertas_reabastecimiento
ORDER BY unidades_faltantes DESC, sede_nombre
LIMIT 15;
