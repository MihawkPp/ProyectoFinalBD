-- Q16: Productos de baja rotacion (sin ventas en 90 dias, NOT EXISTS)
SELECT p.id_producto, p.sku, p.nombre AS producto, c.nombre AS categoria, p.precio_lista,
  SUM(i.existencia_actual) AS stock_inmovilizado,
  ROUND(SUM(i.existencia_actual) * p.precio_lista, 2) AS capital_estancado
FROM fdw_catalogo.productos p
JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
JOIN fdw_inventarios.inventarios i ON i.id_producto = p.id_producto
WHERE p.estado = 'ACTIVO'
  AND NOT EXISTS (
    SELECT 1 FROM fdw_ventas.pedidos_venta pv
    JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
    WHERE dp.id_producto = p.id_producto
      AND pv.estado IN ('CONFIRMADO', 'DESPACHADO', 'ENTREGADO')
      AND pv.fecha_pedido >= (DATE '2026-10-31' - INTERVAL '90 days')
  )
GROUP BY p.id_producto, p.sku, p.nombre, c.nombre, p.precio_lista
HAVING SUM(i.existencia_actual) > 0
ORDER BY capital_estancado DESC
LIMIT 15;
