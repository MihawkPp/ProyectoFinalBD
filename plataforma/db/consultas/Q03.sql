-- Q03: Productos activos sin inventario en alguna sede (NOT EXISTS)
SELECT s.nombre AS sede, p.id_producto, p.sku, p.nombre AS producto, c.nombre AS categoria
FROM fdw_catalogo.productos p
CROSS JOIN fdw_catalogo.sedes s
JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
WHERE p.estado = 'ACTIVO'
  AND NOT EXISTS (
    SELECT 1 FROM fdw_inventarios.inventarios i
    WHERE i.id_sede = s.id_sede AND i.id_producto = p.id_producto
  )
ORDER BY s.id_sede, p.id_producto
LIMIT 15;
