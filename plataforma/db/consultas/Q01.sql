-- Q01: Inventario consolidado valorizado por producto y sede
SELECT
  s.nombre AS sede, p.sku, p.nombre AS producto, c.nombre AS categoria,
  SUM(i.existencia_actual) AS existencias, p.precio_lista,
  ROUND(SUM(i.existencia_actual) * p.precio_lista, 2) AS valor_total
FROM fdw_inventarios.inventarios i
JOIN fdw_catalogo.sedes s ON s.id_sede = i.id_sede
JOIN fdw_catalogo.productos p ON p.id_producto = i.id_producto
JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
GROUP BY s.id_sede, s.nombre, p.sku, p.nombre, c.nombre, p.precio_lista
ORDER BY s.id_sede, valor_total DESC
LIMIT 15;
