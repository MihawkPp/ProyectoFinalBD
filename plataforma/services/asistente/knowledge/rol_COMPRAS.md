# Guía para el rol Compras

Usted trabaja con **Compras** (órdenes, recepciones y compras pendientes) para cualquier almacén y consulta el **Catálogo**. No tiene acceso a Inventario, Ventas, Reportes ni Administración.

## Su día a día

1. **Emitir una orden**: Compras → Órdenes de compra → «Nueva orden». Elija proveedor y almacén destino, agregue productos (por defecto, cantidad 10 y el costo de referencia del proveedor) y pulse «Emitir orden por <total>».
2. **Seguir lo pendiente**: Compras → Compras pendientes muestra cada producto por llegar, con la entrega estimada y la marca «Vencida» si ya pasó.
3. **Registrar la llegada**: en el detalle de la orden, «Registrar recepción». Anote lo que llegó y pulse «Recibir todo» o la recepción parcial. El stock sube en el almacén destino.
4. **Cancelar**: «Cancelar orden», solo si está EMITIDA y sin recepciones.

## Preguntas frecuentes de compras

- **El producto no tiene costo al agregarlo.** Ese proveedor no lo tiene registrado: escriba el costo unitario. Registrar la relación producto-proveedor (costo de referencia y plazo) lo hace el Administrador en Catálogo.
- **No aparece un proveedor o un producto.** Solo se compran proveedores, productos y almacenes activos.
- **¿Cómo se calcula la entrega estimada?** Si la deja vacía: hoy + el mayor plazo de entrega del proveedor para esos productos (8 días si no hay plazo).
- **Llegó más de lo pedido.** No se puede recibir más de lo pendiente de la orden.
- **Dice «Recepción en proceso con inventarios».** La orden no cambió todavía; se completa sola y reintentar con las mismas cantidades es seguro.
- **Me equivoqué en una orden.** Las órdenes no se editan. Si está EMITIDA sin recepciones, cancélela y emita otra.
- **¿Puedo ver cuánto hay en bodega?** No tiene acceso a Inventario; consulte con el equipo de Inventario o Gerencia.
