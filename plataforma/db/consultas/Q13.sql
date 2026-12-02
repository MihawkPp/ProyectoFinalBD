-- Q13: Transferencias en transito y dias transcurridos
SELECT id_transferencia,
  sede_origen || ' (' || almacen_origen || ')' AS origen,
  sede_destino || ' (' || almacen_destino || ')' AS destino,
  fecha_despacho, dias_en_transito, sku, producto_nombre, cantidad_enviada
FROM vista_transferencias_en_transito
ORDER BY dias_en_transito DESC, id_transferencia
LIMIT 15;
