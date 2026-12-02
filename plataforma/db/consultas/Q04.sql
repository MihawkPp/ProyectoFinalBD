-- Q04: Top 5 productos mas vendidos por sede y mes (CTE + DENSE_RANK)
WITH ventas_producto_mes AS (
  SELECT pv.id_sede, s.nombre AS sede, TO_CHAR(pv.fecha_pedido, 'YYYY-MM') AS periodo,
    p.sku, p.nombre AS producto,
    SUM(dp.cantidad) AS unidades_vendidas,
    ROUND(SUM(dp.cantidad * dp.precio_unitario), 2) AS total_vendido
  FROM fdw_ventas.pedidos_venta pv
  JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
  JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
  JOIN fdw_catalogo.productos p ON p.id_producto = dp.id_producto
  WHERE pv.estado IN ('CONFIRMADO', 'DESPACHADO', 'ENTREGADO')
  GROUP BY pv.id_sede, s.nombre, TO_CHAR(pv.fecha_pedido, 'YYYY-MM'), p.sku, p.nombre
),
ranking_productos AS (
  SELECT *, DENSE_RANK() OVER (PARTITION BY id_sede, periodo ORDER BY unidades_vendidas DESC) AS ranking
  FROM ventas_producto_mes
)
SELECT sede, periodo, ranking, sku, producto, unidades_vendidas, total_vendido
FROM ranking_productos
WHERE ranking <= 5
ORDER BY id_sede, periodo, ranking
LIMIT 20;
