-- Q15: Oportunidades de redistribucion entre sedes (excedente vs faltante)
SELECT orig.id_sede AS id_sede_origen, so.nombre AS sede_origen,
  dest.id_sede AS id_sede_destino, sd.nombre AS sede_destino,
  p.sku, p.nombre AS producto,
  orig.existencia_actual AS stock_origen, orig.stock_minimo AS minimo_origen,
  dest.existencia_actual AS stock_destino, dest.stock_minimo AS minimo_destino,
  LEAST(orig.existencia_actual - orig.stock_minimo, dest.stock_minimo - dest.existencia_actual) AS cantidad_sugerida_traslado
FROM fdw_inventarios.inventarios orig
JOIN fdw_inventarios.inventarios dest ON dest.id_producto = orig.id_producto AND dest.id_sede <> orig.id_sede
JOIN fdw_catalogo.sedes so ON so.id_sede = orig.id_sede
JOIN fdw_catalogo.sedes sd ON sd.id_sede = dest.id_sede
JOIN fdw_catalogo.productos p ON p.id_producto = orig.id_producto
WHERE orig.existencia_actual > orig.stock_minimo AND dest.existencia_actual < dest.stock_minimo
ORDER BY cantidad_sugerida_traslado DESC
LIMIT 15;
