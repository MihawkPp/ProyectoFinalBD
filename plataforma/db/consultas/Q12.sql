-- Q12: Compras pendientes de recibir por orden y producto
SELECT id_orden_compra, proveedor_nombre AS proveedor, almacen_destino,
  fecha_orden, fecha_estimada, id_producto, producto_nombre AS producto,
  cantidad_solicitada, cantidad_recibida, cantidad_pendiente
FROM vista_compras_pendientes
ORDER BY id_orden_compra, cantidad_pendiente DESC
LIMIT 15;
