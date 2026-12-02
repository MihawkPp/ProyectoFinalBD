-- Q20: Consolidado corporativo por sede + total general (CTE + UNION ALL)
WITH base AS (
  SELECT sede_nombre AS sede, productos_activos, stock_total_unidades,
    pedidos_confirmados, total_facturado, pedidos_pendientes, total_compras, total_transferencias
  FROM vista_reporte_corporativo
)
SELECT * FROM base
UNION ALL
SELECT 'TOTAL CORPORATIVO',
  (SELECT COUNT(*) FROM fdw_catalogo.productos WHERE estado = 'ACTIVO'),
  SUM(stock_total_unidades), SUM(pedidos_confirmados), SUM(total_facturado),
  SUM(pedidos_pendientes), SUM(total_compras), SUM(total_transferencias)
FROM base;
