-- Q10: Demanda pendiente vs inventario disponible (CTE + subconsulta correlacionada)
WITH demanda AS (
  SELECT pv.id_sede, pv.id_almacen, dp.id_producto, SUM(dp.cantidad) AS cantidad_demandada
  FROM fdw_ventas.pedidos_venta pv
  JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
  WHERE pv.estado IN ('PENDIENTE', 'CONFIRMADO')
  GROUP BY pv.id_sede, pv.id_almacen, dp.id_producto
)
SELECT s.nombre AS sede, a.nombre AS almacen, p.sku, p.nombre AS producto,
  d.cantidad_demandada, COALESCE(i.existencia_actual, 0) AS inventario_actual,
  (COALESCE(i.existencia_actual, 0) - d.cantidad_demandada) AS balance_stock,
  CASE WHEN COALESCE(i.existencia_actual, 0) < d.cantidad_demandada
       THEN 'DEFICIT_PARA_DESPACHO' ELSE 'STOCK_SUFICIENTE' END AS situacion
FROM demanda d
JOIN fdw_catalogo.sedes s ON s.id_sede = d.id_sede
JOIN fdw_catalogo.almacenes a ON a.id_almacen = d.id_almacen
JOIN fdw_catalogo.productos p ON p.id_producto = d.id_producto
LEFT JOIN fdw_inventarios.inventarios i
  ON i.id_sede = d.id_sede AND i.id_almacen = d.id_almacen AND i.id_producto = d.id_producto
WHERE d.cantidad_demandada > COALESCE(i.existencia_actual, 0)
ORDER BY balance_stock ASC
LIMIT 15;
