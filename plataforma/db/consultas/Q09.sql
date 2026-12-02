-- Q09: Pedidos abiertos con mas de 15 dias de antiguedad
WITH params AS (SELECT DATE '2026-10-31' AS fecha_corte, 15 AS umbral_dias)
SELECT pv.id_sede, s.nombre AS sede, pv.id_pedido, c.nombre_completo AS cliente,
  pv.fecha_pedido, (p.fecha_corte - pv.fecha_pedido) AS dias_transcurridos,
  pv.estado, pv.total_registrado
FROM fdw_ventas.pedidos_venta pv
CROSS JOIN params p
JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
JOIN fdw_catalogo.clientes c ON c.id_cliente = pv.id_cliente
WHERE pv.estado IN ('PENDIENTE', 'CONFIRMADO')
  AND (p.fecha_corte - pv.fecha_pedido) > p.umbral_dias
ORDER BY dias_transcurridos DESC
LIMIT 15;
