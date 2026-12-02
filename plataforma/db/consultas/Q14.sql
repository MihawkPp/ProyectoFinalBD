-- Q14: Discrepancias entre cantidad enviada y recibida en transferencias
SELECT t.id_transferencia, so.nombre AS sede_origen, sd.nombre AS sede_destino,
  t.fecha_recepcion, p.sku, p.nombre AS producto,
  dt.cantidad_enviada, COALESCE(dt.cantidad_recibida, 0) AS cantidad_recibida,
  (dt.cantidad_enviada - COALESCE(dt.cantidad_recibida, 0)) AS merma_o_faltante
FROM fdw_inventarios.transferencias t
JOIN fdw_inventarios.detalle_transferencia dt ON dt.id_transferencia = t.id_transferencia
JOIN fdw_catalogo.almacenes ao ON ao.id_almacen = t.id_almacen_origen
JOIN fdw_catalogo.sedes so ON so.id_sede = ao.id_sede
JOIN fdw_catalogo.almacenes ad ON ad.id_almacen = t.id_almacen_destino
JOIN fdw_catalogo.sedes sd ON sd.id_sede = ad.id_sede
JOIN fdw_catalogo.productos p ON p.id_producto = dt.id_producto
WHERE t.estado = 'RECIBIDA' AND dt.cantidad_recibida IS DISTINCT FROM dt.cantidad_enviada
ORDER BY merma_o_faltante DESC;
