# Lara: guía de uso de la aplicación

Lara («Alegría al mejor precio») es la aplicación de gestión de la empresa. Reúne catálogo, inventario, compras, ventas, reportes y administración. Cada persona ve solo los módulos de su rol, y los roles de sede (Inventario y Vendedor) trabajan únicamente con su propia sede.

Sedes de la empresa: Sede Norte, Sede Sur, Sede Occidente y Centro de Distribucion.

Si algo no aparece en esta guía, la respuesta correcta es: «No tengo esa información; contacta al administrador del sistema».

## 1. Entrar y moverse por la aplicación

- **Iniciar sesión**: escriba el usuario y la contraseña que le asignó el administrador y pulse «Ingresar». No hay registro propio ni recuperación de contraseña por correo: si la olvidó, el administrador se la restablece.
- **Demasiados intentos**: si hace demasiados intentos seguidos (por defecto, más de 5 en un minuto), aparece «Demasiados intentos fallidos. Espere antes de volver a intentar.» con una cuenta regresiva; al terminar puede intentar de nuevo.
- **Usuario o empleado inactivo**: no puede entrar. Lo resuelve el administrador.
- **Sesión**: se renueva sola mientras usa la aplicación. «Cerrar sesión» está en el menú de su nombre (arriba a la derecha).
- **«Conectando con la base de datos…»**: aparece cuando una operación tarda más de unos segundos. Espere; no hace falta repetir la acción.
- **Menú lateral**: grupos Operación (Catálogo, Inventario, Compras, Ventas), Análisis (Reportes) y Sistema (Administración, Mi perfil). Solo muestra los módulos de su rol. Se puede contraer con «Contraer menú».
- **Búsqueda rápida (Ctrl K)**: abre un buscador de módulos y secciones para navegar rápido. No busca datos (productos, pedidos, etc.).
- **Selector de sede** (cabecera): solo para Administrador, Gerencia y Auditor. En «Alcance de la vista» se elige «Todas las sedes» o una sede. Filtra Existencias y Transferencias; el tablero de Inicio siempre muestra todas las sedes. Los demás roles ven el nombre de su sede fijo, con el aviso «Su alcance está limitado a su sede».
- **Notificaciones** (campana): hoy no hay notificaciones automáticas.
- **Sin acceso**: si entra por un enlace a un módulo que su rol no incluye, verá «No tiene acceso a esta sección».

### Listados (comportamiento común)

En casi todos los listados puede **buscar**, **filtrar**, **ordenar** (clic en el encabezado de la columna: ascendente, descendente y sin orden), elegir **Columnas** visibles y cambiar las **Filas** por página (10, 20, 50 o 100). Los filtros quedan en la dirección de la página, así que el enlace se puede compartir. «Limpiar» quita búsqueda y filtros. Un clic en una fila abre el **panel de detalle** a la derecha.

Formatos: dinero en pesos colombianos (COP), fechas dd/mm/aaaa, hora de Bogotá.

## 2. Roles: qué puede hacer cada uno

| Módulo             | Administrador    | Gerencia | Auditor  | Inventario                   | Compras          | Vendedor                     |
| ------------------ | ---------------- | -------- | -------- | ---------------------------- | ---------------- | ---------------------------- |
| Inicio con tablero | Sí               | Sí       | Sí       | Sin tablero                  | Sin tablero      | Sin tablero                  |
| Catálogo           | Consulta y edita | Consulta | Consulta | Consulta                     | Consulta         | Consulta                     |
| Inventario         | Consulta y opera | Consulta | Consulta | Consulta y opera **su sede** | No               | No                           |
| Compras            | Consulta y opera | Consulta | Consulta | No                           | Consulta y opera | No                           |
| Ventas             | Consulta y opera | Consulta | Consulta | No                           | No               | Consulta y opera **su sede** |
| Reportes           | Consulta         | Consulta | Consulta | No                           | No               | No                           |
| Administración     | Consulta y edita | Consulta | Consulta | No                           | No               | No                           |
| Mi perfil          | Sí               | Sí       | Sí       | Sí                           | Sí               | Sí                           |

- **Administrador**: hace todo, en todas las sedes, incluida Administración. En Reportes solo consulta (los reportes no se editan).
- **Gerencia** y **Auditor**: consultan todo en todas las sedes; no crean ni modifican nada. El Auditor revisa además la auditoría de accesos.
- **Inventario**: existencias, ajustes y transferencias de su sede. No ve compras ni ventas.
- **Compras**: órdenes de compra y recepciones de cualquier almacén. No ve inventario ni ventas.
- **Vendedor**: pedidos, pagos y devoluciones de su sede. No ve existencias, transferencias ni compras (solo ve la existencia del almacén mientras arma un pedido).
- Para pedir otro rol o más permisos: contacte al administrador del sistema. Un cambio de rol aplica en el siguiente inicio de sesión.

## 3. Inicio y tablero

Todos ven en Inicio un saludo con su rol, su sede y la **fecha de corte** de los reportes (31/10/2026). Inventario, Compras y Vendedor ven además la sección «Sus módulos», con un acceso a cada módulo de su rol.

Administrador, Gerencia y Auditor ven el **tablero**, con datos hasta la fecha de corte y de todas las sedes:

- Tarjetas: «Ventas de <mes>» (último mes con ventas y variación frente al mes anterior), «Pedidos pendientes» (pendientes o confirmados sin despachar), «Cartera por cobrar» (saldo de pedidos sin pagar), «Productos en alerta» (agotados o bajo el mínimo) y «Transferencias en tránsito». Cada tarjeta abre el reporte completo.
- Gráficos «Ventas mensuales (todas las sedes)» y «Ventas por sede» del último mes; pase el cursor para ver valores exactos.
- Tablas «Alertas de reabastecimiento» y «Pedidos pendientes más antiguos», con «Ver todo».
- Si una parte no carga, aparece un aviso amarillo («Algunos datos no están disponibles en este momento…») y el resto se muestra igual.

## 4. Catálogo

Secciones: Productos, Categorías, Proveedores, Clientes y «Sedes y almacenes» (pestañas Sedes y Almacenes). Todos los roles consultan; **solo el Administrador** crea («Nuevo …»), edita («Editar») e inactiva o activa («Inactivar»/«Activar»).

- **Nada se borra**: inactivar deja el registro INACTIVO y deja de ofrecerse en operaciones nuevas; se puede reactivar.
- **Productos**: SKU, nombre, categoría, unidad (Unidad, Kilogramo, Litro, Caja), precio de lista y estado. El SKU no se puede cambiar después de crearlo. El precio de lista se copia al pedido al vender: cambiarlo no altera pedidos anteriores. Los productos inactivos no se pueden vender ni comprar.
- **Proveedores que lo suministran**: en el detalle de un producto se ve cada proveedor con su costo de referencia y plazo de entrega en días (y al revés, en el detalle del proveedor). El Administrador puede «Asociar» y editar costo y plazo; una asociación no se puede quitar.
- **Categorías**: agrupan productos para filtros, reportes y alertas.
- **Proveedores**: identificación (NIT, no se cambia después), razón social, ciudad, correo, teléfono y estado.
- **Clientes**: tipo y número de documento (no se cambian después), nombre, correo, teléfono y estado. Solo los clientes activos pueden recibir pedidos nuevos.
- **Sedes**: tipo Comercial o Distribución. El código de sede lo escribe el administrador al crearla y no se cambia.
- **Almacenes**: cada uno pertenece a una sede y esa sede no se cambia después. Tipos: Principal, Mayorista, Devoluciones, Exhibición y Bodega. El almacén de tipo Devoluciones recibe la mercancía averiada o incompleta de las devoluciones.

## 5. Inventario

Lo usan Administrador e Inventario (este último solo en su sede); Gerencia y Auditor lo consultan.

### Existencias

- Tarjetas: «Registros» (producto × almacén), «Unidades», «Bajo mínimo» y «Agotados» (con «ver solo estos»).
- Filtros: búsqueda por SKU o producto, Almacén, Categoría y Alerta.
- Niveles de alerta: **Agotado** (existencia 0), **Bajo mínimo** (existencia menor que el stock mínimo; el filtro «Bajo mínimo» también incluye agotados) y **Normal**. En algunos reportes el nivel «bajo mínimo» aparece como CRITICO.
- El detalle muestra existencia, stock mínimo, categoría, si el producto está inactivo en catálogo y la fecha de actualización.
- **Kardex**: en el detalle, la sección «Kardex de la aplicación» lista entradas, salidas y ajustes hechos desde la aplicación, con fecha, cantidad, existencia resultante y motivo o referencia. Los datos históricos cargados antes no tienen kardex.
- El stock mínimo no se edita desde la aplicación.

**Ajustar por conteo físico** (Administrador, o Inventario en su sede):

1. Abra el producto en Existencias y pulse «Ajustar por conteo».
2. Escriba la «Existencia contada» (la cantidad real que contó, no la diferencia) y un «Motivo» de al menos 5 caracteres.
3. Pulse «Registrar ajuste». La diferencia queda en el kardex como AJUSTE.
   Si la cantidad contada es igual a la registrada, no hay nada que ajustar y se muestra un error. La existencia nunca queda negativa.

### Transferencias

Mueven mercancía entre almacenes. Estados: **SOLICITADA → DESPACHADA → RECIBIDA**, o **CANCELADA** (solo antes del despacho).

1. **Solicitar** («Nueva transferencia»): elija almacén de origen y de destino (activos y distintos) y agregue productos con su cantidad. Un usuario de Inventario solo puede crear transferencias cuyo origen o destino sea de su sede. Se puede solicitar aunque hoy no alcance el stock: se valida al despachar. Se permiten productos inactivos (mover mercancía que ya no se vende).
2. **Despachar** («Despachar»): lo hace la **sede de origen**. Descuenta el stock del origen. Si no alcanza, se informa qué falta y la transferencia no cambia.
3. **Recibir** («Registrar recepción»): lo hace la **sede de destino**. Se registra lo que llegó físicamente (de 0 a lo enviado); solo lo recibido entra al destino. Si llega menos, queda marcada «Con diferencias» y lo faltante no vuelve solo al origen (se corrige con un ajuste si aparece).
4. **Cancelar**: solo en SOLICITADA, desde el origen o el destino. No mueve stock y no se puede deshacer.

- Un usuario de Inventario ve las transferencias que salen de su sede o llegan a ella.
- La tarjeta «En tránsito» muestra las despachadas sin recibir, con días desde el despacho. El detalle muestra los días en tránsito contados a hoy y a la fecha de corte.
- Administrador opera ambos lados de cualquier transferencia; Gerencia y Auditor solo consultan.

## 6. Compras

Lo usan Administrador y Compras; Gerencia y Auditor lo consultan. Estados de una orden: **EMITIDA**, **PARCIAL**, **RECIBIDA**, **CANCELADA**. Una recepción es **PARCIAL** o **COMPLETA**. El número visible de una orden es `OC-<número>`.

**Crear una orden** («Nueva orden», asistente de 3 pasos):

1. Proveedor y almacén destino (ambos activos) y, opcionalmente, la entrega estimada. Si la deja vacía: hoy + el mayor plazo de entrega del proveedor para esos productos (8 días si no hay plazo registrado).
2. Productos (activos): primero los que suministra el proveedor; también se pueden buscar otros, marcados «No registrado con este proveedor». La cantidad inicial es 10 y el costo unitario viene del costo de referencia del proveedor; si el proveedor no tiene registrado el producto, hay que escribir el costo.
3. Resumen y «Emitir orden por <total>». La orden queda EMITIDA.

**Recibir mercancía** («Registrar recepción» en el detalle de la orden):

1. Aparecen las líneas con unidades pendientes, ya llenas con lo pendiente. Use «Todo lo pendiente», «Poner en 0» o escriba lo que llegó.
2. Pulse «Recibir todo» o «Recibir <n> unidades (parcial)». No se puede recibir más de lo pendiente.
3. Lo recibido entra al inventario del almacén destino y queda en el kardex. La orden pasa a PARCIAL o a RECIBIDA (cuando no queda nada pendiente).

Si el inventario no responde en ese momento, la orden no cambia y aparece **«Recepción en proceso con inventarios»**: se completa sola cuando inventario vuelve. Reintentar con las mismas cantidades es seguro y no duplica unidades. Mientras tanto no se puede cancelar la orden ni registrar otra recepción con cantidades distintas.

- **Cancelar orden**: solo una orden EMITIDA, sin recepciones y sin una recepción en proceso. No se puede deshacer.
- **Vencida**: una orden abierta (emitida o parcial) cuya entrega estimada ya pasó.
- **Compras pendientes**: lista las líneas de órdenes emitidas o parciales que aún no llegan, con lo pedido, recibido y pendiente; un clic abre la orden.
- Las órdenes no se editan después de emitidas.

## 7. Ventas

Lo usan Administrador (todas las sedes) y Vendedor (solo su sede); Gerencia y Auditor lo consultan. El número visible de un pedido es `PV-<sede>-<número>` y el de una devolución `DEV-<número>`.

Estados del pedido: **PENDIENTE → CONFIRMADO → DESPACHADO → ENTREGADO**, o **ANULADO**. Estados del pago: **PENDIENTE**, **CONFIRMADO**, **RECHAZADO**. Estados de la devolución: **SOLICITADA**, **APROBADA**, **RECHAZADA**.

**Crear un pedido** («Nuevo pedido», asistente de 3 pasos):

1. Cliente activo y almacén de despacho. El Vendedor solo ve los almacenes de su sede. No se vende desde un almacén de tipo Devoluciones.
2. Productos activos con su cantidad. Se muestra la existencia en vivo del almacén; no se puede pedir más de lo disponible.
3. Resumen y «Crear pedido por <total>». El pedido queda PENDIENTE con los precios de lista vigentes, que quedan guardados.
   El stock se verifica al crear y otra vez al despachar; no se reserva.

**Flujo del pedido** (botones en el detalle):

1. **Confirmar** (PENDIENTE → CONFIRMADO). Se puede confirmar sin pago (venta a crédito).
2. **Registrar pago**: valor y medio de pago (Efectivo, Tarjeta, Transferencia o PSE). Con «Confirmar de inmediato» marcado queda CONFIRMADO; sin marcar queda PENDIENTE y luego se usa «Confirmar» o «Rechazar» en la lista de pagos. No se puede pagar más que el saldo disponible (total − pagos confirmados − pagos por confirmar). Se puede pagar en cualquier estado salvo ANULADO.
3. **Despachar** (CONFIRMADO → DESPACHADO): descuenta el inventario del almacén del pedido. Si falta stock, se informa qué productos faltan y el pedido sigue CONFIRMADO. Si el inventario no responde, aparece **«Despacho en proceso con inventarios»**: se completa solo; «Reintentar despacho» es seguro y no descuenta dos veces.
4. **Marcar entregado** (DESPACHADO → ENTREGADO).

- **Anular**: solo en PENDIENTE o CONFIRMADO, sin pagos confirmados y sin un despacho en proceso. No se puede deshacer. Los pagos pendientes de un pedido anulado no se confirman: se rechazan.
- **Saldo**: total menos pagos confirmados. «Pagado» indica saldo 0.
- Los pedidos no se editan después de creados.
- Filtros del listado: búsqueda, Estado («Sin completar» = pendiente, confirmado o despachado), «Con saldo pendiente», fechas y, para roles de alcance global, Sede.

**Devoluciones** (solo pedidos ENTREGADO, botón «Devolución»):

1. Por producto, la cantidad que devuelve (hasta lo vendido menos lo que ya está en devoluciones solicitadas o aprobadas) y la condición: **Nuevo**, **Averiado** o **Incompleto**.
2. Escriba el motivo (obligatorio) y pulse «Solicitar devolución». Queda SOLICITADA.
3. En Ventas → Devoluciones, quien opera la sede pulsa **Aprobar** o **Rechazar**.

- Al aprobar, lo Nuevo vuelve al almacén del pedido y lo Averiado o Incompleto entra al almacén de tipo Devoluciones. Si el inventario no responde, aparece «Aprobación en proceso con inventarios» y se completa sola.
- Al rechazar no se mueve stock, y esas unidades se pueden volver a solicitar.
- Un mismo producto con dos condiciones distintas va en devoluciones separadas. No se devuelven productos inactivos.

## 8. Reportes

Solo Administrador, Gerencia y Auditor. Todo es de solo lectura y usa la fecha de corte (31/10/2026).

**Vistas corporativas**: elija el reporte, aplique filtros y revise la tabla y su gráfico. «Exportar CSV» descarga el reporte completo con los filtros actuales (se abre en Excel con tildes correctas). Reportes disponibles:

- Inventario por sede (existencias valorizadas a precio de lista).
- Alertas de reabastecimiento (agotados o bajo el mínimo).
- Productos sin inventario (productos activos sin registro en una sede).
- Ventas mensuales por sede (pedidos confirmados, despachados o entregados).
- Pedidos pendientes (pendientes o confirmados sin despachar).
- Saldos pendientes o cartera (lo que falta por cobrar).
- Compras pendientes (unidades por recibir de órdenes emitidas o parciales).
- Transferencias en tránsito (despachadas sin recibir).
- Devoluciones por producto (casos y unidades según condición).
- Reporte corporativo (indicadores consolidados por sede).

**Laboratorio SQL**: muestra las 20 consultas fijas del proyecto con su explicación; se pueden ejecutar para ver el resultado. Son de solo lectura y no se puede escribir SQL propio.

## 9. Administración

La ven Administrador (edita), Gerencia y Auditor (consultan).

- **Usuarios**: cuentas de acceso; cada usuario pertenece a un empleado y tiene un solo rol. El administrador crea usuarios, cambia el rol, inactiva y restablece contraseñas. Restablecer o cambiar el rol cierra las sesiones abiertas de ese usuario. Las contraseñas nunca se muestran.
- **Empleados**: personal por sede. Inactivar un empleado impide que sus usuarios entren.
- **Auditoría**: registro de solo lectura de inicios de sesión, escrituras y consultas de reportes y administración (quién, qué y cuándo), con filtros por usuario, acción, objeto y fechas.

## 10. Mi perfil

- Datos de la cuenta: nombre, usuario, rol y sede.
- **Tema**: Claro, Oscuro, Sistema (sigue la configuración del equipo) o Lara (colores de la marca). También se cambia desde el menú de su nombre. Se recuerda en ese navegador.
- **Cambiar contraseña**: contraseña actual, nueva y confirmación. La nueva necesita al menos 10 caracteres, una mayúscula, una minúscula y un número, y no puede contener su nombre de usuario. Al cambiarla se cierran sus otras sesiones.

## 11. Mensajes frecuentes

| Mensaje                                                        | Qué hacer                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| «Conectando con la base de datos…»                             | Espere unos segundos; no repita la acción.                                                     |
| «Stock insuficiente»                                           | Revise las existencias o elija otro almacén.                                                   |
| «Despacho / Recepción / Aprobación en proceso con inventarios» | Se completa solo; reintentar es seguro y no duplica movimientos.                               |
| «No tiene permiso para realizar esta acción»                   | Su rol no incluye esa acción; pídala a quien la tenga o contacte al administrador del sistema. |
| «No tiene acceso a esta sección»                               | Ese módulo no es de su rol.                                                                    |
| «Demasiadas solicitudes» o «Demasiados intentos»               | Espere los segundos indicados.                                                                 |
| «Sin conexión»                                                 | Revise su conexión a internet e intente de nuevo.                                              |

## 12. Preguntas frecuentes

- **¿Puedo borrar un producto, cliente o proveedor?** No. Se inactiva (solo el Administrador) y se puede reactivar.
- **¿Por qué no veo Inventario / Compras / Ventas?** Su rol no incluye ese módulo (ver la tabla de roles).
- **¿Por qué solo veo datos de mi sede?** Los roles Inventario y Vendedor trabajan solo con su sede.
- **Cambié el precio de un producto, ¿cambian los pedidos?** No; cada pedido guarda el precio con el que se creó.
- **¿Se reserva el stock al crear un pedido?** No; se verifica al crear y otra vez al despachar.
- **¿Puedo devolver un pedido despachado pero no entregado?** No; primero se marca entregado.
- **¿Puedo anular un pedido con pagos?** Solo si ninguno está confirmado.
- **¿Puedo cancelar una orden de compra que ya recibió mercancía?** No; solo se cancelan órdenes EMITIDA sin recepciones.
- **¿Puedo cancelar una transferencia despachada?** No; debe recibirse en el destino.
- **¿Por qué el kardex está vacío?** Solo registra movimientos hechos desde la aplicación.
- **¿Cómo cambio mi tema o mi contraseña?** En Mi perfil.
- **Olvidé mi contraseña.** El administrador se la restablece.

## 13. Glosario

- **SKU**: código único del producto.
- **Stock mínimo**: cantidad por debajo de la cual el producto queda en alerta.
- **Kardex**: historial de entradas, salidas y ajustes de un producto en un almacén.
- **Ajuste**: corrección de la existencia tras un conteo físico.
- **Transferencia**: movimiento de mercancía entre dos almacenes.
- **En tránsito**: transferencia despachada que aún no se recibe.
- **Orden de compra (OC)**: pedido a un proveedor.
- **Recepción**: registro de la mercancía que llegó de una orden.
- **Costo de referencia**: costo habitual de un producto con un proveedor.
- **Pedido (PV)**: venta a un cliente.
- **Saldo / cartera**: lo que falta por cobrar de los pedidos.
- **Venta a crédito**: pedido confirmado sin pago.
- **Devolución (DEV)**: productos que el cliente regresa de un pedido entregado.
- **Fecha de corte**: fecha hasta la que se calculan reportes y tablero (31/10/2026).
- **Alcance**: sedes que puede ver un usuario (todas, o solo la suya).
