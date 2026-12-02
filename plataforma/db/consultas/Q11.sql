-- Q11: Cumplimiento de proveedores (dias de retraso y puntualidad)
WITH primera_entrega AS (
  SELECT id_orden_compra, MIN(fecha_recepcion) AS fecha_primera_recepcion
  FROM fdw_compras.recepciones_compra GROUP BY id_orden_compra
),
ordenes_evaluadas AS (
  SELECT oc.id_proveedor, oc.id_orden_compra, pe.fecha_primera_recepcion,
    GREATEST(pe.fecha_primera_recepcion - oc.fecha_estimada, 0) AS dias_retraso,
    (pe.fecha_primera_recepcion <= oc.fecha_estimada) AS a_tiempo
  FROM fdw_compras.ordenes_compra oc
  LEFT JOIN primera_entrega pe ON pe.id_orden_compra = oc.id_orden_compra
)
SELECT pr.id_proveedor, pr.razon_social AS proveedor, COUNT(*) AS total_ordenes,
  COUNT(*) FILTER (WHERE oe.a_tiempo) AS recibidas_en_plazo,
  ROUND(AVG(oe.dias_retraso), 1) AS promedio_dias_retraso
FROM ordenes_evaluadas oe
JOIN fdw_catalogo.proveedores pr ON pr.id_proveedor = oe.id_proveedor
GROUP BY pr.id_proveedor, pr.razon_social
ORDER BY promedio_dias_retraso DESC, pr.id_proveedor;
