-- Q08: Pedidos con 3 o mas productos distintos (HAVING)
SELECT pv.id_sede, s.nombre AS sede, pv.id_pedido, pv.fecha_pedido, pv.total_registrado,
  COUNT(DISTINCT dp.id_producto) AS productos_distintos, SUM(dp.cantidad) AS total_unidades
FROM fdw_ventas.pedidos_venta pv
JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
GROUP BY pv.id_sede, s.nombre, pv.id_pedido, pv.fecha_pedido, pv.total_registrado
HAVING COUNT(DISTINCT dp.id_producto) >= 3
ORDER BY productos_distintos DESC, pv.total_registrado DESC
LIMIT 15;
