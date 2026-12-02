# Contrato de datos

> **Estado: borrador de Fase 0.** Este documento se generó leyendo los scripts `db/00`–`db/06` y ejecutándolos **sin modificar** en una réplica local de PostgreSQL 16 (6 bases, mismos roles y mismos FDW, con los hosts apuntando a la réplica). El anexo técnico [`data-contract.generated.md`](./data-contract.generated.md) sale de `pg_catalog` + `pg_get_constraintdef` con el rol `u_auditor`.
> **Pendiente:** volver a generarlo contra Neon con `scripts/fase0-verificar.sh` (rol `u_auditor`) y anotar cualquier diferencia. Ninguna base de Neon se ha tocado todavía.

## 1. Proyectos, servicios y responsable lógico

Cada proyecto Neon es una base aislada (`neondb`). El **responsable lógico** es el único servicio que escribe en la entidad; los demás la consultan por HTTP.

| Proyecto Neon       | Servicio (puerto)    | Entidad                                                                                          | Responsable lógico      | Consumidores (vía HTTP)                                      |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------ |
| empresa-catalogo    | `catalogo` (4001)    | `sedes`                                                                                          | catalogo                | identidad, inventarios, compras, ventas, gateway             |
|                     |                      | `almacenes`                                                                                      | catalogo                | inventarios (id_sede, tipo), compras, ventas                 |
|                     |                      | `categorias`                                                                                     | catalogo                | inventarios (filtro), web                                    |
|                     |                      | `productos`                                                                                      | catalogo                | inventarios, compras, ventas (precio_lista, estado)          |
|                     |                      | `proveedores`                                                                                    | catalogo                | compras                                                      |
|                     |                      | `producto_proveedor`                                                                             | catalogo                | compras (costo_referencia)                                   |
|                     |                      | `clientes`                                                                                       | catalogo                | ventas                                                       |
| empresa-identidad   | `identidad` (4002)   | `empleados`                                                                                      | identidad               | ventas, compras (id_empleado), gateway BFF                   |
|                     |                      | `usuarios`                                                                                       | identidad               | gateway (JWT) — **`password_hash` nunca sale del servicio**  |
|                     |                      | `auditoria_accesos`                                                                              | identidad               | gateway y servicios escriben por `POST /internal/auditoria`  |
| empresa-inventarios | `inventarios` (4003) | `inventarios` (particionada)                                                                     | inventarios             | ventas (verificación de stock), compras/ventas (movimientos) |
|                     |                      | `transferencias`, `detalle_transferencia`                                                        | inventarios             | —                                                            |
| empresa-compras     | `compras` (4004)     | `ordenes_compra`, `detalle_orden_compra`, `recepciones_compra`, `detalle_recepcion`              | compras                 | —                                                            |
| empresa-ventas      | `ventas` (4005)      | `pedidos_venta`, `detalle_pedido`, `pagos` (particionadas), `devoluciones`, `detalle_devolucion` | ventas                  | —                                                            |
| empresa-reportes    | `reportes` (4006)    | 10 vistas `vista_*` + esquemas `fdw_*`                                                           | reportes (solo lectura) | gateway (dashboard BFF), web                                 |

## 2. Referencias entre servicios (identificadores compartidos, sin FK)

| Columna                                                      | Referencia lógica                        | Validación en la app                                 |
| ------------------------------------------------------------ | ---------------------------------------- | ---------------------------------------------------- |
| `identidad.empleados.id_sede`                                | `catalogo.sedes`                         | identidad → catalogo antes de crear/editar empleado  |
| `inventarios.inventarios.id_sede / id_almacen / id_producto` | `catalogo.sedes / almacenes / productos` | `id_sede` se deriva del almacén (catalogo)           |
| `inventarios.transferencias.id_almacen_origen / destino`     | `catalogo.almacenes`                     | catalogo `GET /internal/almacenes/:id`               |
| `inventarios.detalle_transferencia.id_producto`              | `catalogo.productos`                     | lookup por lote                                      |
| `compras.ordenes_compra.id_proveedor`                        | `catalogo.proveedores`                   |                                                      |
| `compras.ordenes_compra.id_almacen_destino`                  | `catalogo.almacenes`                     |                                                      |
| `compras.ordenes_compra.id_empleado`                         | `identidad.empleados`                    | sale del JWT                                         |
| `compras.detalle_*.id_producto`                              | `catalogo.productos`                     | costo por defecto de `producto_proveedor`            |
| `ventas.pedidos_venta.id_cliente`                            | `catalogo.clientes`                      | cliente `ACTIVO`                                     |
| `ventas.pedidos_venta.id_almacen`                            | `catalogo.almacenes`                     | el almacén debe pertenecer a `id_sede`               |
| `ventas.pedidos_venta.id_empleado`                           | `identidad.empleados`                    | sale del JWT                                         |
| `ventas.detalle_*.id_producto`                               | `catalogo.productos`                     | producto `ACTIVO` al crear; precio de `precio_lista` |

Integridad inter-base verificada en la réplica con `10_verificacion` CHK 7 y `08` A2: **0 huérfanos**.

## 3. Claves, identidades, secuencias y particiones

- Todas las PK surrogadas son `INTEGER/BIGINT GENERATED ALWAYS AS IDENTITY` (la app **nunca** envía el id; lo recupera con `RETURNING`). **Excepción:** `sedes.id_sede` es `SMALLINT` sin identidad: crear una sede exige indicar el id.
- `pedidos_venta.id_pedido` y `pagos.id_pago` usan `DEFAULT nextval('seq_pedido' | 'seq_pago')` (secuencias globales entre particiones). Tras la siembra: `seq_pedido` = 320, `seq_pago` = 320; un insert de prueba en la réplica devolvió `id_pedido = 321`.
- PK compuestas reales:

| Tabla                   | PK                                   | FK                                     | Partición                                                                 |
| ----------------------- | ------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------- |
| `inventarios`           | `(id_sede, id_almacen, id_producto)` | —                                      | `LIST (id_sede)`: `_norte`=1, `_sur`=2, `_occidente`=3, `_distribucion`=4 |
| `pedidos_venta`         | `(id_sede, id_pedido)`               | —                                      | `LIST (id_sede)`: `pedidos_norte` … `pedidos_distribucion`                |
| `detalle_pedido`        | `(id_sede, id_pedido, id_producto)`  | `(id_sede, id_pedido) → pedidos_venta` | `LIST (id_sede)`                                                          |
| `pagos`                 | `(id_sede, id_pago)`                 | `(id_sede, id_pedido) → pedidos_venta` | `LIST (id_sede)`                                                          |
| `devoluciones`          | `id_devolucion`                      | `(id_sede, id_pedido) → pedidos_venta` | no particionada                                                           |
| `detalle_devolucion`    | `(id_devolucion, id_producto)`       | `id_devolucion → devoluciones`         | —                                                                         |
| `detalle_orden_compra`  | `(id_orden_compra, id_producto)`     | `→ ordenes_compra`                     | —                                                                         |
| `detalle_recepcion`     | `(id_recepcion, id_producto)`        | `→ recepciones_compra`                 | —                                                                         |
| `detalle_transferencia` | `(id_transferencia, id_producto)`    | `→ transferencias`                     | —                                                                         |
| `producto_proveedor`    | `(id_producto, id_proveedor)`        | `→ productos`, `→ proveedores`         | —                                                                         |

- Una sola línea por producto en todos los detalles (PK) ⇒ el servidor fusiona líneas repetidas antes de insertar.
- Cada partición declara `DEFAULT <sede>` en `id_sede` (insertar directamente en la partición no exige la columna).

## 4. Dominios (CHECK) y valores por defecto

| Tabla                   | Restricciones de dominio                                                                                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sedes`                 | `tipo_sede ∈ {COMERCIAL, DISTRIBUCION}`; `estado ∈ {ACTIVO, INACTIVO}`; `nombre` UNIQUE                                                                                                                                                                            |
| `almacenes`             | `tipo_almacen ∈ {PRINCIPAL, MAYORISTA, DEVOLUCIONES, EXHIBICION, BODEGA}`; UNIQUE `(id_sede, nombre)`                                                                                                                                                              |
| `categorias`            | `nombre` UNIQUE; estado                                                                                                                                                                                                                                            |
| `productos`             | `sku` UNIQUE; `precio_lista NUMERIC(14,2) > 0`; `unidad_medida ∈ {UND, KG, LT, CAJA}`; estado                                                                                                                                                                      |
| `proveedores`           | `identificacion` UNIQUE; `correo LIKE '%_@_%._%'`; estado                                                                                                                                                                                                          |
| `producto_proveedor`    | `costo_referencia >= 0`; `plazo_entrega_dias > 0`                                                                                                                                                                                                                  |
| `clientes`              | UNIQUE `(tipo_documento, num_documento)`; `tipo_documento ∈ {CC, CE, NIT, PASAPORTE}`; correo; estado                                                                                                                                                              |
| `empleados`             | `num_documento` UNIQUE; `correo` UNIQUE + formato; estado. **No tiene rol**: el rol está en `usuarios.rol`                                                                                                                                                         |
| `usuarios`              | `nombre_usuario` UNIQUE; `id_empleado` UNIQUE (1 usuario por empleado); `rol ∈ {ADMINISTRADOR, GERENCIA, INVENTARIO, COMPRAS, VENDEDOR, AUDITOR}`; `password_hash VARCHAR(255)` bcrypt `$2a$06$` (coste 6 en la siembra); `fecha_creacion TIMESTAMP DEFAULT now()` |
| `auditoria_accesos`     | `id_usuario NOT NULL` FK; `accion ∈ {SELECT, INSERT, UPDATE, DELETE, LOGIN}` (`VARCHAR(10)`); `objeto_consultado VARCHAR(100)`; `fecha_hora TIMESTAMP DEFAULT now()`                                                                                               |
| `inventarios`           | `existencia_actual >= 0` (`ck_inv_existencia`); `stock_minimo >= 0`, default 0; `fecha_actualizacion TIMESTAMP DEFAULT now()`                                                                                                                                      |
| `transferencias`        | `origen <> destino`; `ck_transf_estado`; `ck_transf_fechas` (despacho ≥ solicitud; recepción exige despacho y ≥ despacho); `ck_transf_estado_fechas` (SOLICITADA sin fechas; DESPACHADA con despacho y sin recepción; RECIBIDA con ambas; CANCELADA libre)         |
| `detalle_transferencia` | `cantidad_enviada > 0`; `cantidad_recibida IS NULL OR >= 0`                                                                                                                                                                                                        |
| `ordenes_compra`        | `fecha_estimada >= fecha_orden`; `estado ∈ {EMITIDA, PARCIAL, RECIBIDA, CANCELADA}`                                                                                                                                                                                |
| `detalle_orden_compra`  | `cantidad_solicitada > 0`; `costo_unitario >= 0`                                                                                                                                                                                                                   |
| `recepciones_compra`    | `estado ∈ {PARCIAL, COMPLETA}`                                                                                                                                                                                                                                     |
| `detalle_recepcion`     | `cantidad_recibida > 0`                                                                                                                                                                                                                                            |
| `pedidos_venta`         | `estado ∈ {PENDIENTE, CONFIRMADO, DESPACHADO, ENTREGADO, ANULADO}`; `total_registrado >= 0` default 0                                                                                                                                                              |
| `detalle_pedido`        | `cantidad > 0`; `precio_unitario >= 0`                                                                                                                                                                                                                             |
| `pagos`                 | `valor > 0`; `medio_pago ∈ {EFECTIVO, TARJETA, TRANSFERENCIA, PSE}`; `estado ∈ {PENDIENTE, CONFIRMADO, RECHAZADO}`                                                                                                                                                 |
| `devoluciones`          | `length(btrim(motivo)) > 0`; `estado ∈ {SOLICITADA, APROBADA, RECHAZADA}`                                                                                                                                                                                          |
| `detalle_devolucion`    | `cantidad > 0`; `condicion_producto ∈ {NUEVO, AVERIADO, INCOMPLETO}`                                                                                                                                                                                               |

La base valida los **valores** de estado, no las **transiciones**: las máquinas de estado (§4 del enunciado de la app) se aplican en los servicios. Las columnas `DATE` no tienen zona; las `TIMESTAMP` son sin zona y con `now()` del servidor (UTC en Neon).

## 5. Vistas

### 5.1 Vistas corporativas (empresa-reportes, `public`) — responsable: `reportes`

Procedencia tomada de `COMMENT ON VIEW`. Filas en la réplica (= datos sembrados).

| Vista                              | Procedencia (`COMMENT ON VIEW`)                                        | Bases que toca vía FDW                 | Filas | Fecha fija   |
| ---------------------------------- | ---------------------------------------------------------------------- | -------------------------------------- | ----- | ------------ |
| `vista_inventario_por_sede`        | inventarios + catalogo (sedes, almacenes, productos, categorias)       | inventarios, catalogo                  | 472   | —            |
| `vista_alertas_reabastecimiento`   | vista_inventario_por_sede                                              | inventarios, catalogo                  | 104   | —            |
| `vista_productos_sin_inventario`   | catalogo (productos, sedes, categorias) + inventarios                  | catalogo, inventarios                  | 4     | —            |
| `vista_ventas_mensuales_por_sede`  | ventas (pedidos_venta, detalle_pedido) + catalogo (sedes)              | ventas, catalogo                       | 24    | —            |
| `vista_pedidos_pendientes`         | ventas + catalogo (sedes, almacenes, clientes) + identidad (empleados) | ventas, catalogo, identidad            | 92    | —            |
| `vista_saldos_pendientes`          | ventas (pedidos_venta, pagos)                                          | ventas                                 | 95    | —            |
| `vista_compras_pendientes`         | compras + catalogo (proveedores, almacenes, productos)                 | compras, catalogo                      | 20    | —            |
| `vista_transferencias_en_transito` | inventarios (transferencias) + catalogo (almacenes, sedes, productos)  | inventarios, catalogo                  | 10    | `2026-10-31` |
| `vista_devoluciones_por_producto`  | ventas (devoluciones) + catalogo (productos, categorias)               | ventas, catalogo                       | 20    | —            |
| `vista_reporte_corporativo`        | catalogo + inventarios + ventas + compras                              | catalogo, inventarios, ventas, compras | 4     | —            |

Las vistas leen los proyectos remotos con el **USER MAPPING de su dueño** (`neondb_owner`), por eso funcionan para `u_auditor`/`u_gerente`. Las tablas `fdw_*` consultadas directamente **solo funcionan para roles con mapeo propio** (comprobado en la réplica: `u_auditor` → `ERROR: user mapping not found for "u_auditor"`).

### 5.2 Vistas locales de cada servicio

| Proyecto    | Vista                                                 | Notas                                                                  |
| ----------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| inventarios | `v_inventarios`                                       | `UNION ALL` de las 4 particiones con `fragmento_origen`                |
| inventarios | `vista_transferencias_en_transito`                    | versión local (ids, sin nombres); fecha fija `2026-10-31`              |
| compras     | `vista_compras_pendientes`                            | versión local (ids, sin nombres)                                       |
| ventas      | `v_pedidos_venta`, `v_detalle_pedido`, `v_pagos`      | `UNION ALL` de particiones con `fragmento_origen`                      |
| ventas      | `vista_pedidos_pendientes`, `vista_saldos_pendientes` | `security_invoker = true`: exigen SELECT en las tablas al que consulta |

`IMPORT FOREIGN SCHEMA public` también importó estas vistas locales como tablas foráneas (`fdw_ventas.vista_saldos_pendientes`, etc.). Las particiones **no** se importan (PostgreSQL ≥ 13).

### 5.3 Esquemas foráneos en empresa-reportes

`fdw_catalogo` (7 tablas), `fdw_identidad` (3), `fdw_inventarios` (3 tablas + 2 vistas), `fdw_compras` (4 + 1 vista), `fdw_ventas` (5 + 5 vistas). Servidores `srv_*` con `host` = endpoint **`-pooler`** de la rama main de cada proyecto, `dbname 'neondb'`, `sslmode 'require'`; un único mapeo por servidor, `FOR CURRENT_USER` (`neondb_owner`).

## 6. Privilegios de base de datos (matriz académica r__/u__)

Resumen; el detalle por tabla está en el anexo. La app **no** usa estos roles: usará `svc_*` (ver `db/09_service_roles_neon.sql`).

| Proyecto    | Resumen                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| catalogo    | Lectura para todos los `r_*`; `r_administrador` ALL                                                                                              |
| identidad   | `r_gerencia`, `r_auditor`: SELECT en `empleados`, `auditoria_accesos` y en `usuarios` **por columna sin `password_hash`**; `r_administrador` ALL |
| inventarios | `r_inventario`: S/I/U en transferencias y detalle; `u_inv_<sede>`: S/I/U solo en su partición; `r_auditor`, `r_gerencia` SELECT                  |
| compras     | `r_compras` S/I/U; `r_auditor`, `r_gerencia` SELECT                                                                                              |
| ventas      | `r_vendedor`: secuencias + devoluciones; `u_vend_<sede>`: S/I/U solo en sus particiones; `r_auditor`, `r_gerencia` SELECT                        |
| reportes    | `r_gerencia`, `r_auditor`, `r_administrador`: SELECT en vistas y `fdw_*` (en `fdw_identidad`, sin `password_hash`)                               |

## 7. Datos sembrados verificados (réplica local)

Todos los conteos del enunciado coinciden.

| Entidad                                               | Esperado              | Réplica                                      |
| ----------------------------------------------------- | --------------------- | -------------------------------------------- |
| sedes / almacenes / categorías                        | 4 / 6 / 5             | 4 / 6 / 5                                    |
| productos (ACTIVO / INACTIVO 77–80)                   | 80 (76 / 4)           | 80 (76 / 4)                                  |
| producto_proveedor / proveedores / clientes           | 110 / 10 / 100        | 110 / 10 / 100                               |
| empleados / usuarios / auditoría                      | 20 / 20 / 40          | 20 / 20 / 40                                 |
| inventarios (Sur sin id > 72)                         | 472                   | 472 (0 filas Sur > 72)                       |
| pedidos (CONF / DESP / ENTR / PEND / ANUL)            | 320 (49/52/158/43/18) | 320 (49/52/158/43/18)                        |
| detalle_pedido                                        | —                     | 586                                          |
| pagos (CONFIRMADO / RECHAZADO)                        | —                     | 320 (311 / 9)                                |
| pedidos con 2 pagos confirmados (50 % + 30 % = 80 %)  | ≈ 20 %                | 52                                           |
| órdenes (RECIB / PARC / EMIT / CANC)                  | 60 (45/5/5/5)         | 60 (45/5/5/5)                                |
| líneas de orden / recepciones / líneas de recepción   | 120 / 50 / 100        | 120 / 50 / 100                               |
| transferencias (RECIB / DESP / SOLIC / CANC) / líneas | 25 (14/5/4/2) / 50    | 25 (14/5/4/2) / 50                           |
| devoluciones (SOLIC / APROB / RECH)                   | 20                    | 20 (6 / 6 / 8); líneas 10 NUEVO, 10 AVERIADO |

Fechas: pedidos del 02/05/2026 al 23/10/2026 (último periodo con datos: **2026-10**, 35 pedidos); pagos hasta 24/10/2026; órdenes del 03/05 al 07/10/2026; devoluciones hasta 01/08/2026.

Anti fan-out (`10` CHK 6): `total_en_vista` = `total_real` = **153.830.700,00**; el JOIN erróneo da 353.945.100,00.

Usuarios de demostración confirmados (rol de `usuarios.rol`, sede de `empleados.id_sede`): `user_1` ADMINISTRADOR (1), `user_2` GERENCIA (1), `user_3` COMPRAS (1), `user_4` VENDEDOR (1), `user_6` AUDITOR (2), `user_7` INVENTARIO (2), `user_9` VENDEDOR (2). Login con `crypt('Pass_2026', password_hash)` verificado.

## 8. Casos del dataset que condicionan la app (no se «arreglan»)

1. **Todas las transferencias sembradas salen del almacén 4 (CD, sede 4)** hacia los almacenes 1–3. Un `INVENTARIO` de Sur (`user_7`) solo podrá **recibir** las que van al almacén 2; no puede despachar ninguna sembrada.
2. **La transferencia 25 (DESPACHADA) incluye los productos 77 y 78, que están INACTIVO.** Recibirla no debe exigir producto activo (la validación de «activo» aplica solo al crear documentos).
3. **7 pedidos abiertos contienen productos INACTIVO** (3 PENDIENTE, 4 CONFIRMADO) y **2 pedidos PENDIENTE de Sur** contienen productos 73–80, que no tienen fila de inventario en Sur: al despacharlos la app responderá 409 por stock (comportamiento correcto, documentado como caso de prueba).
4. Solo existe un almacén `DEVOLUCIONES` (id 6, sede 4). Se busca por tipo, no por id.
5. Los históricos no movieron stock (no hay kardex sembrado).

## 9. Hallazgos para revisión (reportados, **sin corregir**)

| #   | Hallazgo                                                                                                                                                                                                                                           | Impacto                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| H1  | `06_reportes_neon.sql` contiene los **hosts reales** de los 5 endpoints Neon (`ep-…-pooler.c-15.us-east-1.aws.neon.tech`); las contraseñas son placeholders `<<PASSWORD_…>>`. No hay tokens `npg_`.                                                | Los hosts no son secretos, pero junto con las contraseñas publicadas de `u_*` permiten conectarse. Ver H2.             |
| H2  | `00_roles_neon.sql` y `README_NEON.md` publican las contraseñas de los 12 roles `u_*` (incluido `u_admin` con `CREATEROLE`).                                                                                                                       | Esperado (regla 11). Mitigación: `db/09_demo_logins_toggle.sql`.                                                       |
| H3  | `README_NEON.md` §4.4 dice que `r_administrador` tiene SELECT «todo» en `fdw_identidad`, pero `06` no se lo otorga (la línea `GRANT SELECT ON ALL TABLES IN SCHEMA …` omite `fdw_identidad`, y el grant específico es solo para gerencia/auditor). | Discrepancia documental.                                                                                               |
| H4  | `10_verificacion_reportes_neon.sql` (CHK 1, 4, 6b, 6c y 7) y `08` bloque A consultan tablas `fdw_*` directamente: **solo funcionan como `neondb_owner`**. Con `u_auditor` solo corren CHK 2, 3, 5, 6a y 8.                                         | La verificación completa de la Fase 0 exige la cadena de `neondb_owner` de reportes (el script 10 es de solo lectura). |
| H5  | Los servidores FDW usan el endpoint **`-pooler`** (PgBouncer en modo transacción). postgres_fdw funciona así, pero cada consulta abre conexiones remotas por el pooler.                                                                            | Aceptable; se documenta. El repunte de ramas usa también el host pooled.                                               |
| H6  | `sedes.id_sede` no es identidad.                                                                                                                                                                                                                   | El formulario de nueva sede pide el id explícito.                                                                      |
| H7  | Las contraseñas sembradas usan bcrypt coste 6.                                                                                                                                                                                                     | La app creará hashes nuevos con coste 10 (`gen_salt('bf', 10)`); los existentes siguen funcionando.                    |
| H8  | `db/99_parche` no se recibió.                                                                                                                                                                                                                      | No se ha podido leer ni verificar.                                                                                     |

## 10. Tablas de la aplicación (fuera del modelo evaluado)

Creadas por `db/09_app_tables.sql` (aún **no** ejecutado en Neon; probado en la réplica). Todas con `COMMENT ON TABLE 'FUERA DEL MODELO EVALUADO…'`.

| Proyecto        | Tabla                | Uso                                                           |
| --------------- | -------------------- | ------------------------------------------------------------- |
| identidad       | `app_refresh_tokens` | refresh tokens rotativos (hash SHA-256, familia, revocación)  |
| inventarios     | `app_idempotencia`   | `POST /internal/movimientos`: misma clave ⇒ misma respuesta   |
| inventarios     | `app_movimientos`    | kardex de ENTRADA / SALIDA / AJUSTE con existencia resultante |
| compras, ventas | `app_idempotencia`   | header `Idempotency-Key` de los POST que crean documentos     |
| compras, ventas | `app_outbox`         | pasos de saga hacia inventarios y su reintento                |
