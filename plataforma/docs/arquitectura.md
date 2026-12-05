# Arquitectura

## Vista general

```mermaid
flowchart LR
    B[Navegador<br/>React + Vite] -->|HTTPS| C[Caddy<br/>web estática + TLS]
    C -->|/api| G[gateway :8080<br/>JWT · roles · rate-limit · auditoría · BFF]
    G --> CAT[catalogo :4001]
    G --> ID[identidad :4002]
    G --> INV[inventarios :4003]
    G --> COM[compras :4004]
    G --> VEN[ventas :4005]
    G --> REP[reportes :4006]
    G -->|SSE| AS[asistente :4007]
    AS -. /v1 con JWT del usuario .-> CAT & INV & COM & VEN
    INV -. /internal .-> CAT
    COM -. /internal .-> CAT & ID & INV
    VEN -. /internal .-> CAT & ID & INV
    G -. auditoría .-> ID
    CAT --> NC[(Neon<br/>empresa-catalogo)]
    ID --> NI[(empresa-identidad)]
    INV --> NV[(empresa-inventarios)]
    COM --> NO[(empresa-compras)]
    VEN --> NE[(empresa-ventas)]
    REP --> NR[(empresa-reportes)]
    NR == postgres_fdw<br/>solo lectura ==> NC & NI & NV & NO & NE
```

| Pieza               | Responsabilidad                                                                                                                                                                                                                                                                                                                                                  | Detalle               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| **Caddy**           | Única puerta pública: HTTPS automático, archivos de la web, cabeceras de seguridad (CSP sin scripts en línea, HSTS), `/api` → gateway                                                                                                                                                                                                                            | `deploy/Caddyfile`    |
| **gateway**         | Verifica el JWT, aplica la matriz de `packages/shared/permissions.ts`, rate-limit, CORS, helmet, compresión, `x-request-id`, audita escrituras y lecturas sensibles, bloquea `/internal`, compone el BFF                                                                                                                                                         | `gateway/src`         |
| **servicios**       | Uno por dominio, cada uno con **su propio proyecto Neon** (variante justificada de "una instancia con esquemas"). Hablan entre sí solo por HTTP `/internal/*` con `x-service-token`.                                                                                                                                                                             | `services/*`          |
| **asistente**       | Chat de IA de solo lectura (`/api/asistente/chat`, SSE). Llama a Gemini (Google) desde el servidor y consulta las rutas `/v1` de catálogo, inventarios, compras y ventas **con el JWT del usuario**: sin `x-service-token`, sin `/internal` y sin base de datos. El control de acceso vive en su ejecutor de herramientas y en cada servicio, nunca en el prompt | `services/asistente`  |
| **reportes**        | No escribe nunca. Lee las vistas de `db/06` (FDW sobre los cinco proyectos) y ejecuta las 20 consultas fijas de `db/07` en transacciones `READ ONLY`                                                                                                                                                                                                             | `services/reportes`   |
| **packages/shared** | Errores RFC 7807, auth (jose), pool `pg` para PgBouncer, paginación con listas blancas, idempotencia, outbox, permisos, formato                                                                                                                                                                                                                                  | `packages/shared/src` |

### Principios transversales

- **Sin transacciones distribuidas.** Lo que cruza dos bases (recepción, despacho, devolución) es una saga con `app_outbox` y clave de idempotencia determinista: se puede reintentar sin duplicar stock (detalle abajo).
- **SQL siempre parametrizado.** Orden, filtros y columnas se eligen de listas blancas; ninguna entrada del usuario se interpola.
- **Dinero como texto decimal** de extremo a extremo (`NUMERIC` → string → `decimal.js`).
- **Sin borrados físicos.** Estados (`INACTIVO`, `ANULADO`, `CANCELADA`); los roles de servicio no tienen `DELETE` (pruebas en `services/reportes/tests/aislamiento.int.test.ts`).
- **Secretos solo en variables de entorno.** Los logs pasan por `scrubSecrets` y nunca muestran cadenas de conexión; gitleaks revisa el historial en CI.
- **Neon que se suspende.** Reintentos con backoff ante errores de conexión, `/ready` por servicio, aviso "Conectando…" en la web y despertar de todas las bases al iniciar sesión.

### Seguridad por capas

| Capa       | Control                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| Red        | Solo 80/443 públicos; servicios y gateway en red interna de Docker                                                         |
| Contenedor | Usuario `node`, sistema de archivos de solo lectura, `cap_drop: ALL`, `no-new-privileges`, 128 MB                          |
| HTTP       | CSP estricta, HSTS, `X-Frame-Options: DENY`, CORS con lista de orígenes, rate-limit, límite de cuerpo                      |
| Sesión     | Access token de 15 min en memoria; refresh rotativo en cookie `httpOnly` `SameSite`; revocación al inactivar o restablecer |
| Datos      | Roles `svc_*` de mínimo privilegio; `svc_reportes` sin `password_hash` (privilegio por columna); auditoría de solo anexar  |
| Entrada    | Zod en cada ruta; CSV con neutralización de fórmulas; el laboratorio solo acepta un número 1–20                            |

## BFF: tablero y detalle de pedido

```mermaid
sequenceDiagram
    participant W as Web
    participant G as gateway (BFF)
    participant R as reportes
    W->>G: GET /api/bff/dashboard (JWT)
    par 5 lecturas en paralelo (token del usuario, 20 s)
        G->>R: ventas-mensuales
        G->>R: corporativo
        G->>R: alertas-reabastecimiento
        G->>R: pedidos-pendientes
        G->>R: transferencias-en-transito
    end
    G-->>W: KPI + series; lo que falló = null y su nombre en "parcial"
```

El detalle de pedido (`/api/bff/pedidos/:sede/:pedido`) toma el pedido de ventas con el token del usuario (ventas vuelve a aplicar el alcance de sede) y lo completa con el cliente de catálogo y el empleado de identidad (5 s cada uno; si fallan, `null`).

## Saga: recepción de una orden de compra (compras → inventarios)

No hay transacción distribuida entre la base de compras y la de inventarios. La consistencia se logra con
un paso registrado en `app_outbox` y una clave de idempotencia determinista.

```mermaid
sequenceDiagram
    autonumber
    participant U as Usuario (COMPRAS)
    participant C as compras
    participant DBc as Base compras
    participant I as inventarios
    participant DBi as Base inventarios

    U->>C: POST /v1/ordenes/:id/recepciones
    C->>DBc: T1: FOR UPDATE orden, valida pendiente,<br/>app_outbox PENDIENTE (clave recepcion:id:n)
    C->>I: POST /internal/movimientos ENTRADA (idempotencyKey = clave)
    I->>DBi: lock clave, existencias += cantidades, kardex, app_idempotencia
    I-->>C: 201 (o la misma respuesta si la clave ya existía)
    C->>DBc: T2: recepción + detalle, estado de la orden,<br/>app_outbox COMPLETADO
    C-->>U: 201 orden actualizada

    Note over C,I: Inventarios rechaza (4xx) → app_outbox FALLIDO, la orden no cambia, 422/409
    Note over C,I: Inventarios no responde → 503, app_outbox PENDIENTE, la orden no cambia
    Note over C,DBc: Falla T2 → app_outbox PENDIENTE; el reintento repite 3–6 con la misma clave<br/>(inventarios no suma dos veces) y luego T2
```

Puntos de falla cubiertos por pruebas (`services/compras/tests/compras.int.test.ts`):

| Falla                                       | Resultado esperado                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Inventarios caído                           | 503, la orden no cambia; el reintento en segundo plano la completa una sola vez             |
| Inventarios rechaza                         | 422, paso FALLIDO, la clave se reutiliza en el siguiente intento                            |
| Falla el COMMIT local después de la entrada | 500; el reintento del usuario repite la llamada con la misma clave y el stock no se duplica |
| Doble envío simultáneo                      | una sola recepción                                                                          |
| Recepción mayor que lo pendiente            | 422, no se llama a inventarios                                                              |

## Sagas de ventas (ventas → inventarios)

Mismo patrón que la recepción de compras: paso en `app_outbox`, clave determinista y llamada idempotente.

```mermaid
sequenceDiagram
    autonumber
    participant U as Usuario (VENDEDOR)
    participant V as ventas
    participant DBv as Base ventas
    participant I as inventarios
    participant DBi as Base inventarios

    U->>V: POST /v1/pedidos/:sede/:pedido/despachar
    V->>DBv: T1: FOR UPDATE pedido (CONFIRMADO),<br/>app_outbox PENDIENTE (clave pedido:sede:id:despacho)
    V->>I: POST /internal/movimientos SALIDA (idempotencyKey = clave)
    I->>DBi: lock clave, existencias −= cantidades (CHECK ≥ 0), kardex
    I-->>V: 201 (o 409 stock insuficiente)
    V->>DBv: T2: pedido DESPACHADO, app_outbox COMPLETADO
    V-->>U: 200 pedido actualizado

    Note over V,I: 409 stock insuficiente → FALLIDO, el pedido sigue CONFIRMADO
    Note over V,I: Sin respuesta → 503, PENDIENTE, reintento en segundo plano; no se puede anular mientras tanto
```

Aprobar una devolución sigue los mismos pasos con `devolucion:<id>:aprobacion` y una ENTRADA: lo NUEVO
vuelve al almacén del pedido y lo AVERIADO o INCOMPLETO entra al almacén de tipo DEVOLUCIONES.

Puntos de falla cubiertos por pruebas (`services/ventas/tests/ventas.int.test.ts`):

| Falla                                       | Resultado esperado                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| Inventarios caído al despachar o aprobar    | 503, el documento no cambia; el reintento lo completa una sola vez              |
| Stock insuficiente al despachar             | 409, el pedido sigue CONFIRMADO; se puede reintentar cuando haya stock          |
| Falla el COMMIT local después de la SALIDA  | 500; el reintento repite la llamada con la misma clave y no descuenta dos veces |
| Anular o rechazar con la operación en curso | 409                                                                             |
