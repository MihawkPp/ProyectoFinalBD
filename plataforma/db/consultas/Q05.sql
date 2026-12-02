-- Q05: Ventas mensuales y variacion vs mes anterior (CTE + LAG)
WITH mensual AS (
  SELECT id_sede, sede_nombre, periodo, total_vendido FROM vista_ventas_mensuales_por_sede
),
comparativa AS (
  SELECT id_sede, sede_nombre, periodo, total_vendido,
    LAG(total_vendido) OVER (PARTITION BY id_sede ORDER BY periodo) AS venta_mes_anterior
  FROM mensual
)
SELECT sede_nombre, periodo, total_vendido,
  COALESCE(venta_mes_anterior, 0.00) AS venta_mes_anterior,
  ROUND(((total_vendido - venta_mes_anterior) / NULLIF(venta_mes_anterior, 0.00)) * 100.0, 2) AS variacion_pct
FROM comparativa
ORDER BY id_sede, periodo;
