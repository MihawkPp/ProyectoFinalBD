-- Q19: Clasificacion de vendedores por sede (RANK)
WITH ventas_vendedor AS (
  SELECT pv.id_sede, s.nombre AS sede, e.id_empleado, e.nombre_completo AS vendedor,
    COUNT(pv.id_pedido) AS total_pedidos, ROUND(SUM(pv.total_registrado), 2) AS total_facturado
  FROM fdw_ventas.pedidos_venta pv
  JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
  JOIN fdw_identidad.empleados e ON e.id_empleado = pv.id_empleado
  WHERE pv.estado IN ('CONFIRMADO', 'DESPACHADO', 'ENTREGADO')
  GROUP BY pv.id_sede, s.nombre, e.id_empleado, e.nombre_completo
)
SELECT sede,
  RANK() OVER (PARTITION BY id_sede ORDER BY total_facturado DESC) AS puesto_sede,
  vendedor, total_pedidos, total_facturado
FROM ventas_vendedor
ORDER BY id_sede, puesto_sede;
