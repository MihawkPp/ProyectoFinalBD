# Manual de usuario

Plataforma de gestión de la empresa: catálogo, inventario, compras, ventas, reportes y administración. Cada persona ve solo los módulos de su rol, y los roles de sede (inventario, vendedor) trabajan únicamente con su sede.

## 1. Entrar

1. Abra la dirección de la plataforma e ingrese **usuario** y **contraseña**.
2. Tras varios intentos fallidos, el usuario se bloquea unos minutos; el mensaje indica cuánto esperar.
3. La sesión se renueva sola mientras use la aplicación. **Cerrar sesión** está en el menú de su nombre (arriba a la derecha).
4. Si la primera carga tarda, verá "Conectando con la base de datos…": la base se está activando; espere unos segundos.

Atajos: `Ctrl K` abre la búsqueda de módulos y acciones. El tema claro/oscuro está en el menú de su nombre.

## 2. Qué ve cada rol

| Rol           | Módulos                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| Administrador | Todo, con permiso de escritura, incluida Administración.                    |
| Gerencia      | Tablero, todos los módulos en consulta y Reportes.                          |
| Auditor       | Igual que Gerencia, en consulta; revisa la auditoría de accesos.            |
| Inventario    | Catálogo (consulta) e Inventario de **su sede** (ajustes y transferencias). |
| Compras       | Catálogo (consulta) y Compras (órdenes y recepciones).                      |
| Vendedor      | Catálogo (consulta) y Ventas de **su sede** (pedidos, pagos, devoluciones). |

Si entra por un enlace a una sección que su rol no incluye, verá "No tiene acceso a esta sección".

## 3. Inicio y tablero

Gerencia, administración y auditoría ven en Inicio el **tablero** con la _fecha de corte_ (31/10/2026):

- **Ventas del mes**: último mes con ventas hasta la fecha de corte y su variación frente al mes anterior.
- **Pedidos pendientes**, **cartera por cobrar**, **productos en alerta** y **transferencias en tránsito**. Cada tarjeta abre el reporte completo.
- **Ventas mensuales** (línea) y **ventas por sede** (barras): pase el cursor para ver valores exactos.
- **Alertas de reabastecimiento** y **pedidos pendientes más antiguos**.

Si una parte no está disponible, aparece un aviso amarillo y el resto del tablero se muestra igual.

## 4. Catálogo

Productos, categorías, proveedores, clientes, sedes y almacenes. En cada listado puede **buscar**, **filtrar**, **ordenar** (clic en el encabezado), elegir **columnas** y cambiar las **filas por página**. Los filtros quedan en la dirección, así que puede compartir el enlace.

- Clic en una fila → panel de detalle. Con permiso de escritura: **Editar** e **Inactivar/Activar**. Nada se borra: se inactiva.
- En un producto, la sección de proveedores muestra el costo de referencia de cada uno.

## 5. Inventario

- **Existencias**: stock por almacén y producto con su nivel (_Agotado_, _Bajo mínimo_, _OK_). Desde el detalle se ve el **kardex** (movimientos) y, con permiso, se registra un **ajuste** con motivo.
- **Transferencias**: se **solicitan** entre almacenes, se **despachan** (sale del origen) y se **reciben** (entra al destino). Mientras van en camino aparecen en _Transferencias en tránsito_.

## 6. Compras

1. **Nueva orden**: proveedor, almacén destino, fecha estimada y productos (cantidad y costo). Al emitirla queda _EMITIDA_.
2. **Recibir**: desde el detalle, _Recibir todo_ o una recepción parcial por línea. Las cantidades entran al inventario del almacén destino.
3. Si inventario no responde en ese momento, verá **"Recepción en proceso con inventarios"**: se completa sola en segundos. Si tarda, **Reintentar** es seguro (no duplica unidades).
4. **Compras pendientes** lista las líneas con unidades por recibir.

## 7. Ventas

1. **Nuevo pedido**: cliente y almacén → productos (se muestra la existencia en vivo) → resumen → **Crear pedido** (queda _PENDIENTE_).
2. **Confirmar** el pedido.
3. **Registrar pago**: valor y medio de pago; se puede confirmar de inmediato o dejarlo pendiente. No se permite pagar más que el saldo.
4. **Despachar**: descuenta el inventario del almacén del pedido. Si falta stock, se informa qué productos faltan y el pedido no cambia. Si inventario no responde, aparece "Despacho en proceso con inventarios" y se completa solo.
5. **Marcar entregado**.
6. **Devolución** (solo pedidos entregados): cantidades por producto, condición (_Nuevo_, _Averiado_, _Incompleto_) y motivo. Al **aprobarla**, lo nuevo vuelve al almacén del pedido y lo averiado o incompleto entra al almacén de devoluciones.

Un pedido se puede **anular** mientras esté pendiente o confirmado y no tenga pagos confirmados. El número visible es `PV-<sede>-<número>`.

## 8. Reportes

**Vistas corporativas**: elija el reporte (inventario por sede, alertas, productos sin inventario, ventas mensuales, pedidos pendientes, saldos, compras pendientes, transferencias en tránsito, devoluciones por producto, reporte corporativo), aplique filtros y revise la tabla y su gráfico. **Exportar CSV** descarga el reporte completo con los filtros actuales (se abre en Excel con tildes correctas).

**Laboratorio SQL**: las 20 consultas del proyecto. Seleccione una a la izquierda para ver su SQL, pulse **Ejecutar** para ver el resultado y lea la interpretación. Las consultas son fijas y de solo lectura: no se puede escribir SQL propio.

## 9. Administración (administrador; gerencia y auditoría en consulta)

- **Usuarios**: crear (empleado, nombre de usuario, contraseña inicial y rol), cambiar rol, inactivar y **restablecer contraseña** (cierra las sesiones abiertas de ese usuario). La contraseña nunca se muestra.
- **Empleados**: alta y edición por sede; inactivar un empleado impide que sus usuarios entren.
- **Auditoría**: quién hizo qué y cuándo (inicios de sesión, escrituras y consultas de reportes e identidad). Filtre por usuario, acción, objeto y fechas.

## 10. Mi perfil

Cambie su contraseña (mínimo 10 caracteres, con mayúscula, minúscula y número) y su preferencia de tema.

## 11. Asistente

El botón redondo de abajo a la derecha abre el **Asistente de Lara**. Responde dudas sobre el uso de la aplicación y consulta productos, existencias, transferencias, órdenes de compra y pedidos **solo de lo que su rol puede ver** (los roles de sede, solo su sede). Es de solo lectura: explica los pasos, pero no crea ni modifica nada.

- Escriba la pregunta y pulse Enter (Shift+Enter para un salto de línea). Mientras consulta, muestra lo que está haciendo.
- **Reiniciar conversación** la borra. La conversación no se guarda: desaparece al recargar la página o cerrar sesión.
- Hay un límite de mensajes por minuto y por día; si lo alcanza, el aviso indica cuánto esperar.
- Si no sabe algo, lo dirá: en ese caso, contacte al administrador del sistema.

## 12. Mensajes frecuentes

| Mensaje                                                        | Qué hacer                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| "Conectando con la base de datos…"                             | Espere; la base se está activando.                                             |
| "Stock insuficiente"                                           | Revise las existencias o elija otro almacén.                                   |
| "Despacho / Recepción / Aprobación en proceso con inventarios" | Se completa sola en segundos; _Reintentar_ es seguro y no duplica movimientos. |
| "No tiene permiso para realizar esta acción"                   | Su rol no incluye esa acción; pídala a un administrador.                       |
| "Demasiadas solicitudes"                                       | Espere los segundos indicados.                                                 |
