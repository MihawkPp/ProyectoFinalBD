# API

Todo entra por el **gateway** (`/api`). El gateway verifica el JWT, aplica la matriz de roles, limita la tasa, audita y reenvía `/api/<dominio>/*` → `<servicio>/v1/*`. Las rutas `/internal/*` de los servicios **no** son alcanzables desde fuera (el gateway responde 404).

En desarrollo cada servicio publica su OpenAPI en `http://localhost:<puerto>/docs` (se apaga con `NODE_ENV=production`).

## Convenciones

| Tema          | Regla                                                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Autenticación | `Authorization: Bearer <accessToken>` (15 min). El refresh token va en cookie `httpOnly` (`/api/auth/refresh`).                                                                                                          |
| Errores       | RFC 7807 (`application/problem+json`): `type`, `title`, `status`, `detail`, `instance`, `errors[]` por campo. Nunca se devuelve SQL ni trazas.                                                                           |
| Listados      | `page` (≥1), `pageSize` (1–200), `sort` (`campo` o `-campo`, hasta 3, lista blanca), `q` (búsqueda literal). Respuesta `{ data, page, pageSize, total, totalPages }`.                                                    |
| Dinero        | Siempre **string decimal** (`"40300.00"`), nunca número de coma flotante.                                                                                                                                                |
| Fechas        | `DATE` como `AAAA-MM-DD`; marcas de tiempo en ISO 8601 UTC. "Hoy" = America/Bogota.                                                                                                                                      |
| Idempotencia  | `Idempotency-Key` (8–120 caracteres) en las creaciones que mueven dinero o stock. Repetir la misma clave y cuerpo devuelve la respuesta original con `idempotent-replayed: true`; la misma clave con otro cuerpo es 422. |
| Borrados      | No hay `DELETE`: se inactiva (`PATCH { estado: "INACTIVO" }`) o se anula/cancela por estado.                                                                                                                             |
| Trazabilidad  | `x-request-id` se propaga entre servicios y se devuelve en la respuesta.                                                                                                                                                 |
| Tiempos       | 5 s por servicio; reportes 20 s. Base despertando → 503 con `type: base-despertando`; reintente.                                                                                                                         |

## Roles (resumen de la matriz)

| Dominio           | ADMINISTRADOR | GERENCIA | INVENTARIO              | COMPRAS       | VENDEDOR                | AUDITOR |
| ----------------- | ------------- | -------- | ----------------------- | ------------- | ----------------------- | ------- |
| catálogo          | leer/escribir | leer     | leer                    | leer          | leer                    | leer    |
| identidad (admin) | leer/escribir | leer     | —                       | —             | —                       | leer    |
| inventarios       | leer/escribir | leer     | leer/escribir (su sede) | —             | —                       | leer    |
| compras           | leer/escribir | leer     | —                       | leer/escribir | —                       | leer    |
| ventas            | leer/escribir | leer     | —                       | —             | leer/escribir (su sede) | leer    |
| reportes          | leer          | leer     | —                       | —             | —                       | leer    |

La fuente única es `packages/shared/src/permissions.ts`; la web y el gateway la importan.

## Autenticación — `/api/auth`

| Método | Ruta             | Descripción                                                                                                                               |
| ------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/login`    | `{ usuario, password }` → `{ accessToken, expiresIn, usuario }` + cookie de refresh. Bloqueo temporal tras intentos fallidos por usuario. |
| POST   | `/auth/refresh`  | Rota el refresh token (cookie) y entrega un nuevo access token.                                                                           |
| POST   | `/auth/logout`   | Revoca el refresh token.                                                                                                                  |
| GET    | `/auth/me`       | Datos del usuario de la sesión.                                                                                                           |
| POST   | `/auth/password` | Cambio de la propia contraseña (`{ actual, nueva }`; política: 10+ caracteres, mayúscula, minúscula, número).                             |

## Catálogo — `/api/catalogo`

`sedes`, `almacenes`, `categorias`, `productos`, `proveedores`, `clientes`, cada uno con:

| Método | Ruta             | Descripción                                                                    |
| ------ | ---------------- | ------------------------------------------------------------------------------ |
| GET    | `/<recurso>`     | Listado paginado con filtros propios (`estado`, `id_sede`, `id_categoria`, …). |
| GET    | `/<recurso>/:id` | Detalle.                                                                       |
| POST   | `/<recurso>`     | Alta.                                                                          |
| PATCH  | `/<recurso>/:id` | Edición parcial e inactivación.                                                |

Además: `GET/POST /producto-proveedor`, `PATCH /producto-proveedor/:idProducto/:idProveedor`.

## Identidad (administración) — `/api/identidad`

| Método         | Ruta                           | Descripción                                                                                   |
| -------------- | ------------------------------ | --------------------------------------------------------------------------------------------- |
| GET            | `/usuarios`, `/usuarios/:id`   | Usuarios (nunca incluyen `password_hash`). Filtros `rol`, `estado`, `id_sede`.                |
| POST           | `/usuarios`                    | `{ id_empleado, nombre_usuario, password, rol }`.                                             |
| PATCH          | `/usuarios/:id`                | `{ rol?, estado? }`.                                                                          |
| POST           | `/usuarios/:id/password`       | Restablece la contraseña y revoca sus sesiones.                                               |
| GET/POST/PATCH | `/empleados`, `/empleados/:id` | Empleados por sede.                                                                           |
| GET            | `/auditoria`                   | Auditoría de accesos (filtros `usuario`, `accion`, `objeto`, `desde`, `hasta`). Solo lectura. |

## Inventarios — `/api/inventarios`

| Método | Ruta                                                                    | Descripción                                                                  |
| ------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| GET    | `/inventarios`                                                          | Existencias por almacén y producto, con nivel (`AGOTADO`, `CRITICO`, `OK`).  |
| GET    | `/inventarios/resumen`                                                  | Totales por sede/almacén.                                                    |
| GET    | `/inventarios/:idAlmacen/:idProducto/movimientos`                       | Kardex.                                                                      |
| POST   | `/inventarios/ajustes`                                                  | Ajuste con motivo (idempotente).                                             |
| GET    | `/transferencias`, `/transferencias/en-transito`, `/transferencias/:id` | Transferencias.                                                              |
| POST   | `/transferencias`                                                       | Solicitud.                                                                   |
| POST   | `/transferencias/:id/{despachar,recibir,cancelar}`                      | Transiciones (salida en origen al despachar, entrada en destino al recibir). |

## Compras — `/api/compras`

| Método | Ruta                                              | Descripción                                                                                                     |
| ------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| GET    | `/ordenes`, `/ordenes/pendientes`, `/ordenes/:id` | Órdenes y líneas por recibir.                                                                                   |
| POST   | `/ordenes`                                        | Emisión (idempotente).                                                                                          |
| POST   | `/ordenes/:id/cancelar`                           | Cancelación (sin recepciones).                                                                                  |
| POST   | `/ordenes/:id/recepciones`                        | Recepción total o parcial: saga hacia inventarios (entrada). 503 si inventarios no responde; se reintenta sola. |

## Ventas — `/api/ventas`

| Método | Ruta                                                               | Descripción                                                          |
| ------ | ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| GET    | `/pedidos`, `/pedidos/:idSede/:idPedido`                           | Pedidos (el vendedor solo ve su sede).                               |
| GET    | `/pedidos/disponibilidad?id_almacen&ids=1,2`                       | Existencias y precio para el asistente.                              |
| POST   | `/pedidos`                                                         | Crear (idempotente; precio de lista vigente).                        |
| POST   | `/pedidos/:idSede/:idPedido/{confirmar,despachar,entregar,anular}` | Transiciones; despachar es una saga (salida de inventario).          |
| POST   | `/pedidos/:idSede/:idPedido/pagos`                                 | Registrar pago (idempotente; control de sobrepago).                  |
| POST   | `/pagos/:idSede/:idPago/{confirmar,rechazar}`                      | Resolver pago.                                                       |
| GET    | `/devoluciones`, `/devoluciones/:id`                               | Devoluciones.                                                        |
| POST   | `/pedidos/:idSede/:idPedido/devoluciones`                          | Solicitar (solo pedidos ENTREGADO).                                  |
| POST   | `/devoluciones/:id/{aprobar,rechazar}`                             | Aprobar = saga (entrada al almacén del pedido o al de devoluciones). |

## Reportes — `/api/reportes` (solo lectura)

| Método | Ruta                                                                                                                                                                                                                          | Descripción                                                                                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/`                                                                                                                                                                                                                           | Catálogo de las 10 vistas con columnas y filtros permitidos.                                                                                                                                        |
| GET    | `/{inventario-por-sede, alertas-reabastecimiento, productos-sin-inventario, ventas-mensuales, pedidos-pendientes, saldos-pendientes, compras-pendientes, transferencias-en-transito, devoluciones-por-producto, corporativo}` | Vista paginada. Filtros por vista (p. ej. `id_sede`, `nivel_alerta`, `periodo_desde`). Un filtro no permitido es 400. `?format=csv` exporta (BOM, CRLF, máx. 10 000 filas, fórmulas neutralizadas). |
| GET    | `/consultas`, `/consultas/:n`                                                                                                                                                                                                 | Las 20 consultas fijas de `db/07` (SQL, título, interpretación).                                                                                                                                    |
| POST   | `/consultas/:n/ejecutar`                                                                                                                                                                                                      | Ejecuta la consulta `n` (1–20) en `READ ONLY` con 15 s de límite. **No acepta SQL.** Q18 devuelve dos resultados.                                                                                   |

## BFF — `/api/bff`

| Método | Ruta                             | Descripción                                                                                                                                                                                                                   |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/bff/dashboard`                 | Tablero: KPI del último mes con datos hasta la fecha de corte, serie mensual, ventas por sede, alertas, pedidos más antiguos. Las partes que fallen llegan en `null` y se listan en `parcial`. Roles con lectura de reportes. |
| GET    | `/bff/pedidos/:idSede/:idPedido` | Pedido de ventas + `cliente_detalle` (catálogo) + `vendedor_detalle` (identidad). Si catálogo o identidad fallan, esos campos son `null`.                                                                                     |

## Asistente de IA — `/api/asistente` (solo lectura)

Servicio `services/asistente` (puerto 4007). No es un dominio de la matriz: el gateway lo registra aparte, exige JWT (cualquier rol), no comprime la respuesta y usa `ASISTENTE_TIMEOUT_MS` (60 s). Cada mensaje queda en la auditoría como `SELECT asistente:/chat`.

| Método | Ruta              | Descripción                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/asistente/chat` | Cuerpo `{ messages: [{ role: 'user' \| 'assistant', content: string }] }` (alternados, terminando en `user`; cualquier otro campo o bloque → 400). Respuesta `text/event-stream` con eventos `delta` (`{texto}`), `status` (`{mensaje}`), `error` (`{mensaje, codigo, requestId}`) y `done`, más latidos `: ping`. 429 por usuario (`CHAT_RATE_LIMIT_PER_MIN`, `CHAT_DAILY_LIMIT`, en memoria), 503 si `CHAT_ENABLED=false` o sin `ANTHROPIC_API_KEY`. |

Las consultas del asistente van directo a las rutas `/v1` de catálogo, inventarios, compras y ventas **con el JWT del usuario** (cada servicio aplica su matriz y su sede), nunca a `/internal` ni con `x-service-token`. Por eso esas lecturas no pasan por la auditoría del gateway.

## Salud

| Ruta                    | Uso                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `GET <servicio>/health` | Vivo (no toca la base). Lo usa el `HEALTHCHECK` del contenedor.                        |
| `GET <servicio>/ready`  | Lista (consulta la base; 503 si no llega). El asistente no usa base: responde siempre. |
| `GET /api/estado`       | Estado agregado de los seis servicios y el asistente, para monitoreo.                  |
