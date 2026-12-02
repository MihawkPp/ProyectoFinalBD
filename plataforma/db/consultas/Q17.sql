-- Q17: Tasa de devolucion por producto y categoria (CTE)
WITH vend AS (
  SELECT dp.id_producto, SUM(dp.cantidad) AS total_vendido
  FROM fdw_ventas.pedidos_venta pv
  JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
  WHERE pv.estado IN ('CONFIRMADO', 'DESPACHADO', 'ENTREGADO')
    AND pv.fecha_pedido BETWEEN DATE '2026-05-01' AND DATE '2026-10-31'
  GROUP BY dp.id_producto
),
dev AS (
  SELECT dd.id_producto, SUM(dd.cantidad) AS total_devuelto,
    COUNT(DISTINCT d.id_devolucion) AS eventos_devolucion
  FROM fdw_ventas.devoluciones d
  JOIN fdw_ventas.detalle_devolucion dd ON dd.id_devolucion = d.id_devolucion
  WHERE d.fecha_solicitud BETWEEN DATE '2026-05-01' AND DATE '2026-10-31'
  GROUP BY dd.id_producto
)
SELECT p.id_producto, p.sku, p.nombre AS producto, c.nombre AS categoria,
  COALESCE(v.total_vendido, 0) AS unidades_vendidas,
  COALESCE(d.total_devuelto, 0) AS unidades_devueltas,
  COALESCE(d.eventos_devolucion, 0) AS reclamos_totales,
  ROUND((COALESCE(d.total_devuelto, 0)::numeric / NULLIF(v.total_vendido, 0)) * 100.0, 2) AS tasa_devolucion_pct
FROM fdw_catalogo.productos p
JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
LEFT JOIN vend v ON v.id_producto = p.id_producto
LEFT JOIN dev d ON d.id_producto = p.id_producto
WHERE COALESCE(d.total_devuelto, 0) > 0
ORDER BY tasa_devolucion_pct DESC, unidades_devueltas DESC
LIMIT 15;
