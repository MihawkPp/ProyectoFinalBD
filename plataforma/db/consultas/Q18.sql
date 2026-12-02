-- Q18a: Productos en Sede Norte y no en Sede Sur (EXCEPT)
SELECT id_producto, sku, nombre
FROM fdw_catalogo.productos
WHERE id_producto IN (
  SELECT id_producto FROM fdw_inventarios.inventarios WHERE id_sede = 1
  EXCEPT
  SELECT id_producto FROM fdw_inventarios.inventarios WHERE id_sede = 2
)
ORDER BY id_producto;

-- Q18b: Surtido compartido entre Sede Norte y Sede Sur (INTERSECT)
SELECT COUNT(*) AS total_productos_compartidos
FROM (
  SELECT id_producto FROM fdw_inventarios.inventarios WHERE id_sede = 1
  INTERSECT
  SELECT id_producto FROM fdw_inventarios.inventarios WHERE id_sede = 2
) compartidos;
