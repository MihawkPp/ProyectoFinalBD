-- Q06: Clientes multisede (GROUP BY + HAVING)
SELECT c.id_cliente, c.nombre_completo AS cliente, c.correo,
  COUNT(DISTINCT pv.id_sede) AS sedes_atendidas,
  COUNT(pv.id_pedido) AS total_pedidos,
  ROUND(SUM(pv.total_registrado), 2) AS facturacion_total,
  STRING_AGG(DISTINCT s.nombre, ', ' ORDER BY s.nombre) AS detalle_sedes
FROM fdw_ventas.pedidos_venta pv
JOIN fdw_catalogo.clientes c ON c.id_cliente = pv.id_cliente
JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
WHERE pv.estado <> 'ANULADO'
GROUP BY c.id_cliente, c.nombre_completo, c.correo
HAVING COUNT(DISTINCT pv.id_sede) >= 2
ORDER BY sedes_atendidas DESC, facturacion_total DESC
LIMIT 15;
