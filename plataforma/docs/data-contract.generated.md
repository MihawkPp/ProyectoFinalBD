<!-- Generado por scripts/gen-data-contract.sh el 2026-11-25T14:49Z. No editar a mano. -->

## empresa-catalogo

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: plpgsql 1.0

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `public.almacenes` | tabla |  |  |  |
| `public.categorias` | tabla |  |  |  |
| `public.clientes` | tabla |  |  |  |
| `public.producto_proveedor` | tabla |  |  |  |
| `public.productos` | tabla |  |  |  |
| `public.proveedores` | tabla |  |  |  |
| `public.sedes` | tabla |  |  |  |

### `almacenes`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_almacen` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_sede` | smallint | NOT NULL |  |
| `nombre` | character varying(100) | NOT NULL |  |
| `tipo_almacen` | character varying(15) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_almacenes` | PK | `PRIMARY KEY (id_almacen)` |
| `fk_almacenes_sede` | FK | `FOREIGN KEY (id_sede) REFERENCES sedes(id_sede)` |
| `uq_almacenes_nombre` | UNIQUE | `UNIQUE (id_sede, nombre)` |
| `ck_almacenes_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |
| `ck_almacenes_tipo` | CHECK | `CHECK (((tipo_almacen)::text = ANY ((ARRAY['PRINCIPAL'::character varying, 'MAYORISTA'::character varying, 'DEVOLUCIONES'::character varying, 'EXHIBICION'::character varying, 'BODEGA'::character varying])::text[])))` |

### `categorias`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_categoria` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `nombre` | character varying(100) | NOT NULL |  |
| `descripcion` | character varying(255) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_categorias` | PK | `PRIMARY KEY (id_categoria)` |
| `uq_categorias_nombre` | UNIQUE | `UNIQUE (nombre)` |
| `ck_categorias_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |

### `clientes`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_cliente` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `tipo_documento` | character varying(10) | NOT NULL |  |
| `num_documento` | character varying(20) | NOT NULL |  |
| `nombre_completo` | character varying(150) | NOT NULL |  |
| `correo` | character varying(120) | NOT NULL |  |
| `telefono` | character varying(30) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_clientes` | PK | `PRIMARY KEY (id_cliente)` |
| `uq_clientes_doc` | UNIQUE | `UNIQUE (tipo_documento, num_documento)` |
| `ck_clientes_correo` | CHECK | `CHECK (((correo)::text ~~ '%_@_%._%'::text))` |
| `ck_clientes_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |
| `ck_clientes_tipo_doc` | CHECK | `CHECK (((tipo_documento)::text = ANY ((ARRAY['CC'::character varying, 'CE'::character varying, 'NIT'::character varying, 'PASAPORTE'::character varying])::text[])))` |

### `producto_proveedor`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_producto` | integer | NOT NULL |  |
| `id_proveedor` | integer | NOT NULL |  |
| `costo_referencia` | numeric(14,2) | NOT NULL |  |
| `plazo_entrega_dias` | integer | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_producto_proveedor` | PK | `PRIMARY KEY (id_producto, id_proveedor)` |
| `fk_pp_producto` | FK | `FOREIGN KEY (id_producto) REFERENCES productos(id_producto)` |
| `fk_pp_proveedor` | FK | `FOREIGN KEY (id_proveedor) REFERENCES proveedores(id_proveedor)` |
| `ck_pp_costo` | CHECK | `CHECK ((costo_referencia >= (0)::numeric))` |
| `ck_pp_plazo` | CHECK | `CHECK ((plazo_entrega_dias > 0))` |

### `productos`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_producto` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `sku` | character varying(50) | NOT NULL |  |
| `nombre` | character varying(120) | NOT NULL |  |
| `id_categoria` | integer | NOT NULL |  |
| `unidad_medida` | character varying(10) | NOT NULL |  |
| `precio_lista` | numeric(14,2) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_productos` | PK | `PRIMARY KEY (id_producto)` |
| `fk_productos_categoria` | FK | `FOREIGN KEY (id_categoria) REFERENCES categorias(id_categoria)` |
| `uq_productos_sku` | UNIQUE | `UNIQUE (sku)` |
| `ck_productos_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |
| `ck_productos_precio` | CHECK | `CHECK ((precio_lista > (0)::numeric))` |
| `ck_productos_unidad` | CHECK | `CHECK (((unidad_medida)::text = ANY ((ARRAY['UND'::character varying, 'KG'::character varying, 'LT'::character varying, 'CAJA'::character varying])::text[])))` |

### `proveedores`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_proveedor` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `identificacion` | character varying(20) | NOT NULL |  |
| `razon_social` | character varying(150) | NOT NULL |  |
| `ciudad` | character varying(100) | NOT NULL |  |
| `correo` | character varying(120) | NOT NULL |  |
| `telefono` | character varying(30) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_proveedores` | PK | `PRIMARY KEY (id_proveedor)` |
| `uq_proveedores_ident` | UNIQUE | `UNIQUE (identificacion)` |
| `ck_proveedores_correo` | CHECK | `CHECK (((correo)::text ~~ '%_@_%._%'::text))` |
| `ck_proveedores_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |

### `sedes`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_sede` | smallint | NOT NULL |  |
| `nombre` | character varying(100) | NOT NULL |  |
| `ciudad` | character varying(100) | NOT NULL |  |
| `direccion` | character varying(200) | NOT NULL |  |
| `tipo_sede` | character varying(15) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_sedes` | PK | `PRIMARY KEY (id_sede)` |
| `uq_sedes_nombre` | UNIQUE | `UNIQUE (nombre)` |
| `ck_sedes_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |
| `ck_sedes_tipo` | CHECK | `CHECK (((tipo_sede)::text = ANY ((ARRAY['COMERCIAL'::character varying, 'DISTRIBUCION'::character varying])::text[])))` |

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `public.almacenes` | SELECT |
| `r_auditor` | `public.categorias` | SELECT |
| `r_auditor` | `public.clientes` | SELECT |
| `r_auditor` | `public.producto_proveedor` | SELECT |
| `r_auditor` | `public.productos` | SELECT |
| `r_auditor` | `public.proveedores` | SELECT |
| `r_auditor` | `public.sedes` | SELECT |

## empresa-identidad

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: pgcrypto 1.3, plpgsql 1.0

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `public.auditoria_accesos` | tabla |  |  |  |
| `public.empleados` | tabla |  |  |  |
| `public.usuarios` | tabla |  |  |  |

### `auditoria_accesos`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_auditoria` | bigint | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_usuario` | integer | NOT NULL |  |
| `fecha_hora` | timestamp without time zone | NOT NULL | `now()` |
| `accion` | character varying(10) | NOT NULL |  |
| `objeto_consultado` | character varying(100) | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_auditoria` | PK | `PRIMARY KEY (id_auditoria)` |
| `fk_auditoria_usuario` | FK | `FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)` |
| `ck_auditoria_accion` | CHECK | `CHECK (((accion)::text = ANY ((ARRAY['SELECT'::character varying, 'INSERT'::character varying, 'UPDATE'::character varying, 'DELETE'::character varying, 'LOGIN'::character varying])::text[])))` |

### `empleados`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_empleado` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_sede` | smallint | NOT NULL |  |
| `num_documento` | character varying(20) | NOT NULL |  |
| `nombre_completo` | character varying(150) | NOT NULL |  |
| `cargo` | character varying(50) | NOT NULL |  |
| `correo` | character varying(120) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_empleados` | PK | `PRIMARY KEY (id_empleado)` |
| `uq_empleados_correo` | UNIQUE | `UNIQUE (correo)` |
| `uq_empleados_doc` | UNIQUE | `UNIQUE (num_documento)` |
| `ck_empleados_correo` | CHECK | `CHECK (((correo)::text ~~ '%_@_%._%'::text))` |
| `ck_empleados_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |

### `usuarios`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_usuario` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_empleado` | integer | NOT NULL |  |
| `nombre_usuario` | character varying(50) | NOT NULL |  |
| `password_hash` | character varying(255) | NOT NULL |  |
| `rol` | character varying(15) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'ACTIVO'::character varying` |
| `fecha_creacion` | timestamp without time zone | NOT NULL | `now()` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_usuarios` | PK | `PRIMARY KEY (id_usuario)` |
| `fk_usuarios_empleado` | FK | `FOREIGN KEY (id_empleado) REFERENCES empleados(id_empleado)` |
| `uq_usuarios_empleado` | UNIQUE | `UNIQUE (id_empleado)` |
| `uq_usuarios_nombre` | UNIQUE | `UNIQUE (nombre_usuario)` |
| `ck_usuarios_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'INACTIVO'::character varying])::text[])))` |
| `ck_usuarios_rol` | CHECK | `CHECK (((rol)::text = ANY ((ARRAY['ADMINISTRADOR'::character varying, 'GERENCIA'::character varying, 'INVENTARIO'::character varying, 'COMPRAS'::character varying, 'VENDEDOR'::character varying, 'AUDITOR'::character varying])::text[])))` |

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `public.auditoria_accesos` | SELECT |
| `r_auditor` | `public.empleados` | SELECT |

Privilegios por columna:
- `r_auditor → public.usuarios(estado)`
- `r_auditor → public.usuarios(fecha_creacion)`
- `r_auditor → public.usuarios(id_empleado)`
- `r_auditor → public.usuarios(id_usuario)`
- `r_auditor → public.usuarios(nombre_usuario)`
- `r_auditor → public.usuarios(rol)`

## empresa-inventarios

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: plpgsql 1.0

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `public.inventarios` | tabla particionada |  |  |  |
| `public.detalle_transferencia` | tabla |  |  |  |
| `public.transferencias` | tabla |  |  |  |
| `public.v_inventarios` | vista |  |  |  |
| `public.vista_transferencias_en_transito` | vista |  |  |  |
| `public.inventarios_distribucion` | tabla | `inventarios` | FOR VALUES IN ('4') |  |
| `public.inventarios_norte` | tabla | `inventarios` | FOR VALUES IN ('1') |  |
| `public.inventarios_occidente` | tabla | `inventarios` | FOR VALUES IN ('3') |  |
| `public.inventarios_sur` | tabla | `inventarios` | FOR VALUES IN ('2') |  |

### `detalle_transferencia`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_transferencia` | integer | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `cantidad_enviada` | integer | NOT NULL |  |
| `cantidad_recibida` | integer | NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_detalle_transferencia` | PK | `PRIMARY KEY (id_transferencia, id_producto)` |
| `fk_dt_transferencia` | FK | `FOREIGN KEY (id_transferencia) REFERENCES transferencias(id_transferencia)` |
| `ck_dt_enviada` | CHECK | `CHECK ((cantidad_enviada > 0))` |
| `ck_dt_recibida` | CHECK | `CHECK (((cantidad_recibida IS NULL) OR (cantidad_recibida >= 0)))` |

### `inventarios`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_sede` | smallint | NOT NULL |  |
| `id_almacen` | integer | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `existencia_actual` | integer | NOT NULL | `0` |
| `stock_minimo` | integer | NOT NULL | `0` |
| `fecha_actualizacion` | timestamp without time zone | NOT NULL | `now()` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_inventarios` | PK | `PRIMARY KEY (id_sede, id_almacen, id_producto)` |
| `ck_inv_existencia` | CHECK | `CHECK ((existencia_actual >= 0))` |
| `ck_inv_minimo` | CHECK | `CHECK ((stock_minimo >= 0))` |

Particionada: `PARTITION BY LIST (id_sede)`

Índices adicionales:
- `ix_inventarios_producto → CREATE INDEX ix_inventarios_producto ON ONLY public.inventarios USING btree (id_producto)`

### `transferencias`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_transferencia` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_almacen_origen` | integer | NOT NULL |  |
| `id_almacen_destino` | integer | NOT NULL |  |
| `fecha_solicitud` | date | NOT NULL |  |
| `fecha_despacho` | date | NULL |  |
| `fecha_recepcion` | date | NULL |  |
| `estado` | character varying(12) | NOT NULL | `'SOLICITADA'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_transferencias` | PK | `PRIMARY KEY (id_transferencia)` |
| `ck_transf_almacenes` | CHECK | `CHECK ((id_almacen_origen <> id_almacen_destino))` |
| `ck_transf_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['SOLICITADA'::character varying, 'DESPACHADA'::character varying, 'RECIBIDA'::character varying, 'CANCELADA'::character varying])::text[])))` |
| `ck_transf_estado_fechas` | CHECK | `CHECK (((((estado)::text = 'SOLICITADA'::text) AND (fecha_despacho IS NULL) AND (fecha_recepcion IS NULL)) OR (((estado)::text = 'DESPACHADA'::text) AND (fecha_despacho IS NOT NULL) AND (fecha_recepcion IS NULL)) OR (((estado)::text = 'RECIBIDA'::text) AND (fecha_despacho IS NOT NULL) AND (fecha_recepcion IS NOT NULL)) OR ((estado)::text = 'CANCELADA'::text)))` |
| `ck_transf_fechas` | CHECK | `CHECK ((((fecha_despacho IS NULL) OR (fecha_despacho >= fecha_solicitud)) AND ((fecha_recepcion IS NULL) OR ((fecha_despacho IS NOT NULL) AND (fecha_recepcion >= fecha_despacho)))))` |

<details><summary>Vista <code>v_inventarios</code></summary>

```sql
 SELECT 'inventarios_norte'::text AS fragmento_origen,
    inventarios_norte.id_sede,
    inventarios_norte.id_almacen,
    inventarios_norte.id_producto,
    inventarios_norte.existencia_actual,
    inventarios_norte.stock_minimo,
    inventarios_norte.fecha_actualizacion
   FROM inventarios_norte
UNION ALL
 SELECT 'inventarios_sur'::text AS fragmento_origen,
    inventarios_sur.id_sede,
    inventarios_sur.id_almacen,
    inventarios_sur.id_producto,
    inventarios_sur.existencia_actual,
    inventarios_sur.stock_minimo,
    inventarios_sur.fecha_actualizacion
   FROM inventarios_sur
UNION ALL
 SELECT 'inventarios_occidente'::text AS fragmento_origen,
    inventarios_occidente.id_sede,
    inventarios_occidente.id_almacen,
    inventarios_occidente.id_producto,
    inventarios_occidente.existencia_actual,
    inventarios_occidente.stock_minimo,
    inventarios_occidente.fecha_actualizacion
   FROM inventarios_occidente
UNION ALL
 SELECT 'inventarios_distribucion'::text AS fragmento_origen,
    inventarios_distribucion.id_sede,
    inventarios_distribucion.id_almacen,
    inventarios_distribucion.id_producto,
    inventarios_distribucion.existencia_actual,
    inventarios_distribucion.stock_minimo,
    inventarios_distribucion.fecha_actualizacion
   FROM inventarios_distribucion;
```
</details>

<details><summary>Vista <code>vista_transferencias_en_transito</code></summary>

```sql
 SELECT t.id_transferencia,
    t.id_almacen_origen,
    t.id_almacen_destino,
    t.fecha_solicitud,
    t.fecha_despacho,
    dt.id_producto,
    dt.cantidad_enviada,
    '2026-10-31'::date - t.fecha_despacho AS dias_en_transito
   FROM transferencias t
     JOIN detalle_transferencia dt ON dt.id_transferencia = t.id_transferencia
  WHERE t.estado::text = 'DESPACHADA'::text AND t.fecha_recepcion IS NULL;
```
</details>

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `public.detalle_transferencia` | SELECT |
| `r_auditor` | `public.inventarios` | SELECT |
| `r_auditor` | `public.inventarios_distribucion` | SELECT |
| `r_auditor` | `public.inventarios_norte` | SELECT |
| `r_auditor` | `public.inventarios_occidente` | SELECT |
| `r_auditor` | `public.inventarios_sur` | SELECT |
| `r_auditor` | `public.transferencias` | SELECT |
| `r_auditor` | `public.v_inventarios` | SELECT |
| `r_auditor` | `public.vista_transferencias_en_transito` | SELECT |

## empresa-compras

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: plpgsql 1.0

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `public.detalle_orden_compra` | tabla |  |  |  |
| `public.detalle_recepcion` | tabla |  |  |  |
| `public.ordenes_compra` | tabla |  |  |  |
| `public.recepciones_compra` | tabla |  |  |  |
| `public.vista_compras_pendientes` | vista |  |  |  |

### `detalle_orden_compra`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_orden_compra` | integer | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `cantidad_solicitada` | integer | NOT NULL |  |
| `costo_unitario` | numeric(14,2) | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_detalle_orden_compra` | PK | `PRIMARY KEY (id_orden_compra, id_producto)` |
| `fk_doc_orden` | FK | `FOREIGN KEY (id_orden_compra) REFERENCES ordenes_compra(id_orden_compra)` |
| `ck_doc_cantidad` | CHECK | `CHECK ((cantidad_solicitada > 0))` |
| `ck_doc_costo` | CHECK | `CHECK ((costo_unitario >= (0)::numeric))` |

### `detalle_recepcion`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_recepcion` | integer | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `cantidad_recibida` | integer | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_detalle_recepcion` | PK | `PRIMARY KEY (id_recepcion, id_producto)` |
| `fk_dr_recepcion` | FK | `FOREIGN KEY (id_recepcion) REFERENCES recepciones_compra(id_recepcion)` |
| `ck_dr_cantidad` | CHECK | `CHECK ((cantidad_recibida > 0))` |

### `ordenes_compra`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_orden_compra` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_proveedor` | integer | NOT NULL |  |
| `id_almacen_destino` | integer | NOT NULL |  |
| `id_empleado` | integer | NOT NULL |  |
| `fecha_orden` | date | NOT NULL |  |
| `fecha_estimada` | date | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'EMITIDA'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_ordenes_compra` | PK | `PRIMARY KEY (id_orden_compra)` |
| `ck_oc_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['EMITIDA'::character varying, 'PARCIAL'::character varying, 'RECIBIDA'::character varying, 'CANCELADA'::character varying])::text[])))` |
| `ck_oc_fechas` | CHECK | `CHECK ((fecha_estimada >= fecha_orden))` |

### `recepciones_compra`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_recepcion` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_orden_compra` | integer | NOT NULL |  |
| `fecha_recepcion` | date | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_recepciones_compra` | PK | `PRIMARY KEY (id_recepcion)` |
| `fk_recepcion_orden` | FK | `FOREIGN KEY (id_orden_compra) REFERENCES ordenes_compra(id_orden_compra)` |
| `ck_recepcion_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['PARCIAL'::character varying, 'COMPLETA'::character varying])::text[])))` |

Índices adicionales:
- `ix_recepciones_orden → CREATE INDEX ix_recepciones_orden ON public.recepciones_compra USING btree (id_orden_compra)`

<details><summary>Vista <code>vista_compras_pendientes</code></summary>

```sql
 WITH recepciones_acum AS (
         SELECT r.id_orden_compra,
            dr.id_producto,
            sum(dr.cantidad_recibida) AS total_recibido
           FROM recepciones_compra r
             JOIN detalle_recepcion dr ON dr.id_recepcion = r.id_recepcion
          GROUP BY r.id_orden_compra, dr.id_producto
        )
 SELECT oc.id_orden_compra,
    oc.id_proveedor,
    oc.id_almacen_destino,
    oc.fecha_orden,
    oc.fecha_estimada,
    oc.estado AS estado_orden,
    doc.id_producto,
    doc.cantidad_solicitada,
    COALESCE(ra.total_recibido, 0::bigint) AS cantidad_recibida,
    doc.cantidad_solicitada - COALESCE(ra.total_recibido, 0::bigint) AS cantidad_pendiente
   FROM ordenes_compra oc
     JOIN detalle_orden_compra doc ON doc.id_orden_compra = oc.id_orden_compra
     LEFT JOIN recepciones_acum ra ON ra.id_orden_compra = oc.id_orden_compra AND ra.id_producto = doc.id_producto
  WHERE (oc.estado::text = ANY (ARRAY['EMITIDA'::character varying, 'PARCIAL'::character varying]::text[])) AND (doc.cantidad_solicitada - COALESCE(ra.total_recibido, 0::bigint)) > 0;
```
</details>

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `public.detalle_orden_compra` | SELECT |
| `r_auditor` | `public.detalle_recepcion` | SELECT |
| `r_auditor` | `public.ordenes_compra` | SELECT |
| `r_auditor` | `public.recepciones_compra` | SELECT |
| `r_auditor` | `public.vista_compras_pendientes` | SELECT |

## empresa-ventas

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: plpgsql 1.0

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `public.detalle_pedido` | tabla particionada |  |  |  |
| `public.pagos` | tabla particionada |  |  |  |
| `public.pedidos_venta` | tabla particionada |  |  |  |
| `public.detalle_devolucion` | tabla |  |  |  |
| `public.devoluciones` | tabla |  |  |  |
| `public.v_detalle_pedido` | vista |  |  |  |
| `public.v_pagos` | vista |  |  |  |
| `public.v_pedidos_venta` | vista |  |  |  |
| `public.vista_pedidos_pendientes` | vista |  |  |  |
| `public.vista_saldos_pendientes` | vista |  |  |  |
| `public.detalle_pedido_distribucion` | tabla | `detalle_pedido` | FOR VALUES IN ('4') |  |
| `public.detalle_pedido_norte` | tabla | `detalle_pedido` | FOR VALUES IN ('1') |  |
| `public.detalle_pedido_occidente` | tabla | `detalle_pedido` | FOR VALUES IN ('3') |  |
| `public.detalle_pedido_sur` | tabla | `detalle_pedido` | FOR VALUES IN ('2') |  |
| `public.pagos_distribucion` | tabla | `pagos` | FOR VALUES IN ('4') |  |
| `public.pagos_norte` | tabla | `pagos` | FOR VALUES IN ('1') |  |
| `public.pagos_occidente` | tabla | `pagos` | FOR VALUES IN ('3') |  |
| `public.pagos_sur` | tabla | `pagos` | FOR VALUES IN ('2') |  |
| `public.pedidos_distribucion` | tabla | `pedidos_venta` | FOR VALUES IN ('4') |  |
| `public.pedidos_norte` | tabla | `pedidos_venta` | FOR VALUES IN ('1') |  |
| `public.pedidos_occidente` | tabla | `pedidos_venta` | FOR VALUES IN ('3') |  |
| `public.pedidos_sur` | tabla | `pedidos_venta` | FOR VALUES IN ('2') |  |

### `detalle_devolucion`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_devolucion` | integer | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `cantidad` | integer | NOT NULL |  |
| `condicion_producto` | character varying(15) | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_detalle_devolucion` | PK | `PRIMARY KEY (id_devolucion, id_producto)` |
| `fk_dd_devolucion` | FK | `FOREIGN KEY (id_devolucion) REFERENCES devoluciones(id_devolucion)` |
| `ck_dd_cantidad` | CHECK | `CHECK ((cantidad > 0))` |
| `ck_dd_condicion` | CHECK | `CHECK (((condicion_producto)::text = ANY ((ARRAY['NUEVO'::character varying, 'AVERIADO'::character varying, 'INCOMPLETO'::character varying])::text[])))` |

### `detalle_pedido`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_sede` | smallint | NOT NULL |  |
| `id_pedido` | bigint | NOT NULL |  |
| `id_producto` | integer | NOT NULL |  |
| `cantidad` | integer | NOT NULL |  |
| `precio_unitario` | numeric(14,2) | NOT NULL |  |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_detalle_pedido` | PK | `PRIMARY KEY (id_sede, id_pedido, id_producto)` |
| `detalle_pedido_id_sede_id_pedido_fkey` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_norte(id_sede, id_pedido)` |
| `detalle_pedido_id_sede_id_pedido_fkey1` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_sur(id_sede, id_pedido)` |
| `detalle_pedido_id_sede_id_pedido_fkey2` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_occidente(id_sede, id_pedido)` |
| `detalle_pedido_id_sede_id_pedido_fkey3` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_distribucion(id_sede, id_pedido)` |
| `fk_detalle_pedido` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_venta(id_sede, id_pedido)` |
| `ck_dped_cantidad` | CHECK | `CHECK ((cantidad > 0))` |
| `ck_dped_precio` | CHECK | `CHECK ((precio_unitario >= (0)::numeric))` |

Particionada: `PARTITION BY LIST (id_sede)`

Índices adicionales:
- `ix_detalle_pedido_producto → CREATE INDEX ix_detalle_pedido_producto ON ONLY public.detalle_pedido USING btree (id_producto)`

### `devoluciones`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_devolucion` | integer | NOT NULL | `GENERATED ALWAYS AS IDENTITY` |
| `id_sede` | smallint | NOT NULL |  |
| `id_pedido` | bigint | NOT NULL |  |
| `fecha_solicitud` | date | NOT NULL |  |
| `motivo` | character varying(255) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'SOLICITADA'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_devoluciones` | PK | `PRIMARY KEY (id_devolucion)` |
| `devoluciones_id_sede_id_pedido_fkey` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_norte(id_sede, id_pedido)` |
| `devoluciones_id_sede_id_pedido_fkey1` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_sur(id_sede, id_pedido)` |
| `devoluciones_id_sede_id_pedido_fkey2` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_occidente(id_sede, id_pedido)` |
| `devoluciones_id_sede_id_pedido_fkey3` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_distribucion(id_sede, id_pedido)` |
| `fk_devoluciones_pedido` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_venta(id_sede, id_pedido)` |
| `ck_dev_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['SOLICITADA'::character varying, 'APROBADA'::character varying, 'RECHAZADA'::character varying])::text[])))` |
| `ck_dev_motivo` | CHECK | `CHECK ((length(btrim((motivo)::text)) > 0))` |

Índices adicionales:
- `ix_devoluciones_pedido → CREATE INDEX ix_devoluciones_pedido ON public.devoluciones USING btree (id_sede, id_pedido)`

### `pagos`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_pago` | bigint | NOT NULL | `nextval('seq_pago'::regclass)` |
| `id_sede` | smallint | NOT NULL |  |
| `id_pedido` | bigint | NOT NULL |  |
| `fecha_pago` | date | NOT NULL |  |
| `valor` | numeric(14,2) | NOT NULL |  |
| `medio_pago` | character varying(15) | NOT NULL |  |
| `estado` | character varying(10) | NOT NULL | `'PENDIENTE'::character varying` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_pagos` | PK | `PRIMARY KEY (id_sede, id_pago)` |
| `fk_pagos_pedido` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_venta(id_sede, id_pedido)` |
| `pagos_id_sede_id_pedido_fkey` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_norte(id_sede, id_pedido)` |
| `pagos_id_sede_id_pedido_fkey1` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_sur(id_sede, id_pedido)` |
| `pagos_id_sede_id_pedido_fkey2` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_occidente(id_sede, id_pedido)` |
| `pagos_id_sede_id_pedido_fkey3` | FK | `FOREIGN KEY (id_sede, id_pedido) REFERENCES pedidos_distribucion(id_sede, id_pedido)` |
| `ck_pagos_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'CONFIRMADO'::character varying, 'RECHAZADO'::character varying])::text[])))` |
| `ck_pagos_medio` | CHECK | `CHECK (((medio_pago)::text = ANY ((ARRAY['EFECTIVO'::character varying, 'TARJETA'::character varying, 'TRANSFERENCIA'::character varying, 'PSE'::character varying])::text[])))` |
| `ck_pagos_valor` | CHECK | `CHECK ((valor > (0)::numeric))` |

Particionada: `PARTITION BY LIST (id_sede)`

Índices adicionales:
- `ix_pagos_pedido → CREATE INDEX ix_pagos_pedido ON ONLY public.pagos USING btree (id_sede, id_pedido)`

### `pedidos_venta`

| Columna | Tipo | Nulo | Default / identidad |
|---|---|---|---|
| `id_sede` | smallint | NOT NULL |  |
| `id_pedido` | bigint | NOT NULL | `nextval('seq_pedido'::regclass)` |
| `id_almacen` | integer | NOT NULL |  |
| `id_cliente` | integer | NOT NULL |  |
| `id_empleado` | integer | NOT NULL |  |
| `fecha_pedido` | date | NOT NULL |  |
| `estado` | character varying(12) | NOT NULL | `'PENDIENTE'::character varying` |
| `total_registrado` | numeric(14,2) | NOT NULL | `0.00` |

| Restricción | Tipo | Definición |
|---|---|---|
| `pk_pedidos_venta` | PK | `PRIMARY KEY (id_sede, id_pedido)` |
| `ck_pedidos_estado` | CHECK | `CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'CONFIRMADO'::character varying, 'DESPACHADO'::character varying, 'ENTREGADO'::character varying, 'ANULADO'::character varying])::text[])))` |
| `ck_pedidos_total` | CHECK | `CHECK ((total_registrado >= (0)::numeric))` |

Particionada: `PARTITION BY LIST (id_sede)`

Índices adicionales:
- `ix_pedidos_cliente → CREATE INDEX ix_pedidos_cliente ON ONLY public.pedidos_venta USING btree (id_cliente)`
- `ix_pedidos_fecha → CREATE INDEX ix_pedidos_fecha ON ONLY public.pedidos_venta USING btree (fecha_pedido)`

Secuencias (no identidad): `seq_pedido, seq_pago`

<details><summary>Vista <code>v_detalle_pedido</code></summary>

```sql
 SELECT 'detalle_pedido_norte'::text AS fragmento_origen,
    detalle_pedido_norte.id_sede,
    detalle_pedido_norte.id_pedido,
    detalle_pedido_norte.id_producto,
    detalle_pedido_norte.cantidad,
    detalle_pedido_norte.precio_unitario
   FROM detalle_pedido_norte
UNION ALL
 SELECT 'detalle_pedido_sur'::text AS fragmento_origen,
    detalle_pedido_sur.id_sede,
    detalle_pedido_sur.id_pedido,
    detalle_pedido_sur.id_producto,
    detalle_pedido_sur.cantidad,
    detalle_pedido_sur.precio_unitario
   FROM detalle_pedido_sur
UNION ALL
 SELECT 'detalle_pedido_occidente'::text AS fragmento_origen,
    detalle_pedido_occidente.id_sede,
    detalle_pedido_occidente.id_pedido,
    detalle_pedido_occidente.id_producto,
    detalle_pedido_occidente.cantidad,
    detalle_pedido_occidente.precio_unitario
   FROM detalle_pedido_occidente
UNION ALL
 SELECT 'detalle_pedido_distribucion'::text AS fragmento_origen,
    detalle_pedido_distribucion.id_sede,
    detalle_pedido_distribucion.id_pedido,
    detalle_pedido_distribucion.id_producto,
    detalle_pedido_distribucion.cantidad,
    detalle_pedido_distribucion.precio_unitario
   FROM detalle_pedido_distribucion;
```
</details>

<details><summary>Vista <code>v_pagos</code></summary>

```sql
 SELECT 'pagos_norte'::text AS fragmento_origen,
    pagos_norte.id_pago,
    pagos_norte.id_sede,
    pagos_norte.id_pedido,
    pagos_norte.fecha_pago,
    pagos_norte.valor,
    pagos_norte.medio_pago,
    pagos_norte.estado
   FROM pagos_norte
UNION ALL
 SELECT 'pagos_sur'::text AS fragmento_origen,
    pagos_sur.id_pago,
    pagos_sur.id_sede,
    pagos_sur.id_pedido,
    pagos_sur.fecha_pago,
    pagos_sur.valor,
    pagos_sur.medio_pago,
    pagos_sur.estado
   FROM pagos_sur
UNION ALL
 SELECT 'pagos_occidente'::text AS fragmento_origen,
    pagos_occidente.id_pago,
    pagos_occidente.id_sede,
    pagos_occidente.id_pedido,
    pagos_occidente.fecha_pago,
    pagos_occidente.valor,
    pagos_occidente.medio_pago,
    pagos_occidente.estado
   FROM pagos_occidente
UNION ALL
 SELECT 'pagos_distribucion'::text AS fragmento_origen,
    pagos_distribucion.id_pago,
    pagos_distribucion.id_sede,
    pagos_distribucion.id_pedido,
    pagos_distribucion.fecha_pago,
    pagos_distribucion.valor,
    pagos_distribucion.medio_pago,
    pagos_distribucion.estado
   FROM pagos_distribucion;
```
</details>

<details><summary>Vista <code>v_pedidos_venta</code></summary>

```sql
 SELECT 'pedidos_norte'::text AS fragmento_origen,
    pedidos_norte.id_sede,
    pedidos_norte.id_pedido,
    pedidos_norte.id_almacen,
    pedidos_norte.id_cliente,
    pedidos_norte.id_empleado,
    pedidos_norte.fecha_pedido,
    pedidos_norte.estado,
    pedidos_norte.total_registrado
   FROM pedidos_norte
UNION ALL
 SELECT 'pedidos_sur'::text AS fragmento_origen,
    pedidos_sur.id_sede,
    pedidos_sur.id_pedido,
    pedidos_sur.id_almacen,
    pedidos_sur.id_cliente,
    pedidos_sur.id_empleado,
    pedidos_sur.fecha_pedido,
    pedidos_sur.estado,
    pedidos_sur.total_registrado
   FROM pedidos_sur
UNION ALL
 SELECT 'pedidos_occidente'::text AS fragmento_origen,
    pedidos_occidente.id_sede,
    pedidos_occidente.id_pedido,
    pedidos_occidente.id_almacen,
    pedidos_occidente.id_cliente,
    pedidos_occidente.id_empleado,
    pedidos_occidente.fecha_pedido,
    pedidos_occidente.estado,
    pedidos_occidente.total_registrado
   FROM pedidos_occidente
UNION ALL
 SELECT 'pedidos_distribucion'::text AS fragmento_origen,
    pedidos_distribucion.id_sede,
    pedidos_distribucion.id_pedido,
    pedidos_distribucion.id_almacen,
    pedidos_distribucion.id_cliente,
    pedidos_distribucion.id_empleado,
    pedidos_distribucion.fecha_pedido,
    pedidos_distribucion.estado,
    pedidos_distribucion.total_registrado
   FROM pedidos_distribucion;
```
</details>

<details><summary>Vista <code>vista_pedidos_pendientes</code></summary>

```sql
 SELECT id_sede,
    id_pedido,
    id_almacen,
    id_cliente,
    id_empleado,
    fecha_pedido,
    estado,
    total_registrado
   FROM pedidos_venta
  WHERE estado::text = ANY (ARRAY['PENDIENTE'::character varying, 'CONFIRMADO'::character varying]::text[]);
```
</details>

<details><summary>Vista <code>vista_saldos_pendientes</code></summary>

```sql
 WITH pagos_conf AS (
         SELECT pagos.id_sede,
            pagos.id_pedido,
            sum(pagos.valor) AS total_pagado
           FROM pagos
          WHERE pagos.estado::text = 'CONFIRMADO'::text
          GROUP BY pagos.id_sede, pagos.id_pedido
        )
 SELECT pv.id_sede,
    pv.id_pedido,
    pv.fecha_pedido,
    pv.estado AS estado_pedido,
    pv.total_registrado,
    COALESCE(pc.total_pagado, 0.00) AS total_pagado,
    round(pv.total_registrado - COALESCE(pc.total_pagado, 0.00), 2) AS saldo_pendiente
   FROM pedidos_venta pv
     LEFT JOIN pagos_conf pc ON pc.id_sede = pv.id_sede AND pc.id_pedido = pv.id_pedido
  WHERE pv.estado::text <> 'ANULADO'::text AND (pv.total_registrado - COALESCE(pc.total_pagado, 0.00)) > 0::numeric;
```
</details>

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `public.detalle_devolucion` | SELECT |
| `r_auditor` | `public.detalle_pedido` | SELECT |
| `r_auditor` | `public.detalle_pedido_distribucion` | SELECT |
| `r_auditor` | `public.detalle_pedido_norte` | SELECT |
| `r_auditor` | `public.detalle_pedido_occidente` | SELECT |
| `r_auditor` | `public.detalle_pedido_sur` | SELECT |
| `r_auditor` | `public.devoluciones` | SELECT |
| `r_auditor` | `public.pagos` | SELECT |
| `r_auditor` | `public.pagos_distribucion` | SELECT |
| `r_auditor` | `public.pagos_norte` | SELECT |
| `r_auditor` | `public.pagos_occidente` | SELECT |
| `r_auditor` | `public.pagos_sur` | SELECT |
| `r_auditor` | `public.pedidos_distribucion` | SELECT |
| `r_auditor` | `public.pedidos_norte` | SELECT |
| `r_auditor` | `public.pedidos_occidente` | SELECT |
| `r_auditor` | `public.pedidos_sur` | SELECT |
| `r_auditor` | `public.pedidos_venta` | SELECT |
| `r_auditor` | `public.v_detalle_pedido` | SELECT |
| `r_auditor` | `public.v_pagos` | SELECT |
| `r_auditor` | `public.v_pedidos_venta` | SELECT |
| `r_auditor` | `public.vista_pedidos_pendientes` | SELECT |
| `r_auditor` | `public.vista_saldos_pendientes` | SELECT |

## empresa-reportes

Servidor: `16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)` · rol de lectura: `u_auditor`

Extensiones: plpgsql 1.0, postgres_fdw 1.1

| Relación | Tipo | Partición de | Límite | Comentario |
|---|---|---|---|---|
| `fdw_catalogo.almacenes` | tabla foránea |  |  |  |
| `fdw_catalogo.categorias` | tabla foránea |  |  |  |
| `fdw_catalogo.clientes` | tabla foránea |  |  |  |
| `fdw_catalogo.producto_proveedor` | tabla foránea |  |  |  |
| `fdw_catalogo.productos` | tabla foránea |  |  |  |
| `fdw_catalogo.proveedores` | tabla foránea |  |  |  |
| `fdw_catalogo.sedes` | tabla foránea |  |  |  |
| `fdw_compras.detalle_orden_compra` | tabla foránea |  |  |  |
| `fdw_compras.detalle_recepcion` | tabla foránea |  |  |  |
| `fdw_compras.ordenes_compra` | tabla foránea |  |  |  |
| `fdw_compras.recepciones_compra` | tabla foránea |  |  |  |
| `fdw_compras.vista_compras_pendientes` | tabla foránea |  |  |  |
| `fdw_identidad.auditoria_accesos` | tabla foránea |  |  |  |
| `fdw_identidad.empleados` | tabla foránea |  |  |  |
| `fdw_identidad.usuarios` | tabla foránea |  |  |  |
| `fdw_inventarios.detalle_transferencia` | tabla foránea |  |  |  |
| `fdw_inventarios.inventarios` | tabla foránea |  |  |  |
| `fdw_inventarios.transferencias` | tabla foránea |  |  |  |
| `fdw_inventarios.v_inventarios` | tabla foránea |  |  |  |
| `fdw_inventarios.vista_transferencias_en_transito` | tabla foránea |  |  |  |
| `fdw_ventas.detalle_devolucion` | tabla foránea |  |  |  |
| `fdw_ventas.detalle_pedido` | tabla foránea |  |  |  |
| `fdw_ventas.devoluciones` | tabla foránea |  |  |  |
| `fdw_ventas.pagos` | tabla foránea |  |  |  |
| `fdw_ventas.pedidos_venta` | tabla foránea |  |  |  |
| `fdw_ventas.v_detalle_pedido` | tabla foránea |  |  |  |
| `fdw_ventas.v_pagos` | tabla foránea |  |  |  |
| `fdw_ventas.v_pedidos_venta` | tabla foránea |  |  |  |
| `fdw_ventas.vista_pedidos_pendientes` | tabla foránea |  |  |  |
| `fdw_ventas.vista_saldos_pendientes` | tabla foránea |  |  |  |
| `public.vista_alertas_reabastecimiento` | vista |  |  | Fuentes: vista_inventario_por_sede |
| `public.vista_compras_pendientes` | vista |  |  | Fuentes: compras + catalogo (proveedores, almacenes, productos) |
| `public.vista_devoluciones_por_producto` | vista |  |  | Fuentes: ventas (devoluciones) + catalogo (productos, categorias) |
| `public.vista_inventario_por_sede` | vista |  |  | Fuentes: inventarios + catalogo (sedes, almacenes, productos, categorias) |
| `public.vista_pedidos_pendientes` | vista |  |  | Fuentes: ventas + catalogo (sedes, almacenes, clientes) + identidad (empleados) |
| `public.vista_productos_sin_inventario` | vista |  |  | Fuentes: catalogo (productos, sedes, categorias) + inventarios |
| `public.vista_reporte_corporativo` | vista |  |  | Fuentes: catalogo + inventarios + ventas + compras |
| `public.vista_saldos_pendientes` | vista |  |  | Fuentes: ventas (pedidos_venta, pagos) |
| `public.vista_transferencias_en_transito` | vista |  |  | Fuentes: inventarios (transferencias) + catalogo (almacenes, sedes, productos) |
| `public.vista_ventas_mensuales_por_sede` | vista |  |  | Fuentes: ventas (pedidos_venta, detalle_pedido) + catalogo (sedes) |

<details><summary>Vista <code>vista_alertas_reabastecimiento</code></summary>

```sql
 SELECT id_sede,
    sede_nombre,
    id_almacen,
    almacen_nombre,
    id_producto,
    sku,
    producto_nombre,
    categoria_nombre,
    existencia_actual,
    stock_minimo,
    stock_minimo - existencia_actual AS unidades_faltantes,
        CASE
            WHEN existencia_actual = 0 THEN 'AGOTADO'::text
            ELSE 'CRITICO'::text
        END AS nivel_alerta
   FROM vista_inventario_por_sede
  WHERE existencia_actual = 0 OR existencia_actual < stock_minimo;
```
</details>

<details><summary>Vista <code>vista_compras_pendientes</code></summary>

```sql
 WITH recepciones_acum AS (
         SELECT r.id_orden_compra,
            dr.id_producto,
            sum(dr.cantidad_recibida) AS total_recibido
           FROM fdw_compras.recepciones_compra r
             JOIN fdw_compras.detalle_recepcion dr ON dr.id_recepcion = r.id_recepcion
          GROUP BY r.id_orden_compra, dr.id_producto
        )
 SELECT oc.id_orden_compra,
    oc.id_proveedor,
    pr.razon_social AS proveedor_nombre,
    oc.id_almacen_destino,
    a.nombre AS almacen_destino,
    oc.fecha_orden,
    oc.fecha_estimada,
    oc.estado AS estado_orden,
    doc.id_producto,
    p.nombre AS producto_nombre,
    doc.cantidad_solicitada,
    COALESCE(ra.total_recibido, 0::bigint) AS cantidad_recibida,
    doc.cantidad_solicitada - COALESCE(ra.total_recibido, 0::bigint) AS cantidad_pendiente
   FROM fdw_compras.ordenes_compra oc
     JOIN fdw_compras.detalle_orden_compra doc ON doc.id_orden_compra = oc.id_orden_compra
     JOIN fdw_catalogo.proveedores pr ON pr.id_proveedor = oc.id_proveedor
     JOIN fdw_catalogo.almacenes a ON a.id_almacen = oc.id_almacen_destino
     JOIN fdw_catalogo.productos p ON p.id_producto = doc.id_producto
     LEFT JOIN recepciones_acum ra ON ra.id_orden_compra = oc.id_orden_compra AND ra.id_producto = doc.id_producto
  WHERE (oc.estado::text = ANY (ARRAY['EMITIDA'::character varying, 'PARCIAL'::character varying]::text[])) AND (doc.cantidad_solicitada - COALESCE(ra.total_recibido, 0::bigint)) > 0;
```
</details>

<details><summary>Vista <code>vista_devoluciones_por_producto</code></summary>

```sql
 SELECT p.id_producto,
    p.sku,
    p.nombre AS producto_nombre,
    c.nombre AS categoria_nombre,
    count(DISTINCT d.id_devolucion) AS total_casos,
    sum(dd.cantidad) AS unidades_devueltas,
    count(*) FILTER (WHERE dd.condicion_producto::text = 'AVERIADO'::text) AS casos_averiado,
    count(*) FILTER (WHERE dd.condicion_producto::text = 'NUEVO'::text) AS casos_nuevo
   FROM fdw_ventas.devoluciones d
     JOIN fdw_ventas.detalle_devolucion dd ON dd.id_devolucion = d.id_devolucion
     JOIN fdw_catalogo.productos p ON p.id_producto = dd.id_producto
     JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
  GROUP BY p.id_producto, p.sku, p.nombre, c.nombre;
```
</details>

<details><summary>Vista <code>vista_inventario_por_sede</code></summary>

```sql
 SELECT s.id_sede,
    s.nombre AS sede_nombre,
    a.id_almacen,
    a.nombre AS almacen_nombre,
    p.id_producto,
    p.sku,
    p.nombre AS producto_nombre,
    c.nombre AS categoria_nombre,
    i.existencia_actual,
    i.stock_minimo,
    p.precio_lista,
    round(i.existencia_actual::numeric * p.precio_lista, 2) AS valor_inventario
   FROM fdw_inventarios.inventarios i
     JOIN fdw_catalogo.sedes s ON s.id_sede = i.id_sede
     JOIN fdw_catalogo.almacenes a ON a.id_almacen = i.id_almacen
     JOIN fdw_catalogo.productos p ON p.id_producto = i.id_producto
     JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria;
```
</details>

<details><summary>Vista <code>vista_pedidos_pendientes</code></summary>

```sql
 SELECT pv.id_sede,
    s.nombre AS sede_nombre,
    pv.id_pedido,
    pv.id_almacen,
    a.nombre AS almacen_nombre,
    pv.id_cliente,
    c.nombre_completo AS cliente_nombre,
    pv.id_empleado,
    e.nombre_completo AS vendedor_nombre,
    pv.fecha_pedido,
    pv.estado,
    pv.total_registrado
   FROM fdw_ventas.pedidos_venta pv
     JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
     JOIN fdw_catalogo.almacenes a ON a.id_almacen = pv.id_almacen
     JOIN fdw_catalogo.clientes c ON c.id_cliente = pv.id_cliente
     JOIN fdw_identidad.empleados e ON e.id_empleado = pv.id_empleado
  WHERE pv.estado::text = ANY (ARRAY['PENDIENTE'::character varying, 'CONFIRMADO'::character varying]::text[]);
```
</details>

<details><summary>Vista <code>vista_productos_sin_inventario</code></summary>

```sql
 SELECT s.id_sede,
    s.nombre AS sede_nombre,
    p.id_producto,
    p.sku,
    p.nombre AS producto_nombre,
    c.nombre AS categoria_nombre
   FROM fdw_catalogo.productos p
     CROSS JOIN fdw_catalogo.sedes s
     JOIN fdw_catalogo.categorias c ON c.id_categoria = p.id_categoria
  WHERE p.estado::text = 'ACTIVO'::text AND NOT (EXISTS ( SELECT 1
           FROM fdw_inventarios.inventarios i
          WHERE i.id_sede = s.id_sede AND i.id_producto = p.id_producto));
```
</details>

<details><summary>Vista <code>vista_reporte_corporativo</code></summary>

```sql
 WITH inv_sede AS (
         SELECT i.id_sede,
            count(DISTINCT i.id_producto) FILTER (WHERE p.estado::text = 'ACTIVO'::text) AS productos_activos,
            sum(i.existencia_actual) AS stock_total_unidades
           FROM fdw_inventarios.inventarios i
             JOIN fdw_catalogo.productos p ON p.id_producto = i.id_producto
          GROUP BY i.id_sede
        ), ven_sede AS (
         SELECT pedidos_venta.id_sede,
            count(DISTINCT pedidos_venta.id_pedido) AS pedidos_confirmados,
            COALESCE(sum(pedidos_venta.total_registrado), 0.00) AS total_facturado
           FROM fdw_ventas.pedidos_venta
          WHERE pedidos_venta.estado::text = ANY (ARRAY['CONFIRMADO'::character varying, 'DESPACHADO'::character varying, 'ENTREGADO'::character varying]::text[])
          GROUP BY pedidos_venta.id_sede
        ), ped_pend AS (
         SELECT pedidos_venta.id_sede,
            count(*) AS pedidos_pendientes
           FROM fdw_ventas.pedidos_venta
          WHERE pedidos_venta.estado::text = ANY (ARRAY['PENDIENTE'::character varying, 'CONFIRMADO'::character varying]::text[])
          GROUP BY pedidos_venta.id_sede
        ), com_sede AS (
         SELECT a.id_sede,
            count(DISTINCT oc.id_orden_compra) AS total_compras
           FROM fdw_compras.ordenes_compra oc
             JOIN fdw_catalogo.almacenes a ON a.id_almacen = oc.id_almacen_destino
          GROUP BY a.id_sede
        ), tra_sede AS (
         SELECT a.id_sede,
            count(DISTINCT t.id_transferencia) AS total_transferencias
           FROM fdw_inventarios.transferencias t
             JOIN fdw_catalogo.almacenes a ON a.id_almacen = t.id_almacen_origen
          GROUP BY a.id_sede
        ), pag_sede AS (
         SELECT pagos.id_sede,
            count(*) AS total_pagos_recibidos,
            COALESCE(sum(pagos.valor), 0.00) AS total_recaudado
           FROM fdw_ventas.pagos
          WHERE pagos.estado::text = 'CONFIRMADO'::text
          GROUP BY pagos.id_sede
        ), dev_sede AS (
         SELECT devoluciones.id_sede,
            count(*) AS casos_devolucion
           FROM fdw_ventas.devoluciones
          GROUP BY devoluciones.id_sede
        )
 SELECT s.id_sede,
    s.nombre AS sede_nombre,
    s.ciudad,
    s.tipo_sede,
    COALESCE(inv.productos_activos, 0::bigint) AS productos_activos,
    COALESCE(inv.stock_total_unidades, 0::bigint) AS stock_total_unidades,
    COALESCE(ven.pedidos_confirmados, 0::bigint) AS pedidos_confirmados,
    COALESCE(ven.total_facturado, 0.00) AS total_facturado,
    COALESCE(ped.pedidos_pendientes, 0::bigint) AS pedidos_pendientes,
    COALESCE(com.total_compras, 0::bigint) AS total_compras,
    COALESCE(tra.total_transferencias, 0::bigint) AS total_transferencias,
    COALESCE(pag.total_recaudado, 0.00) AS total_recaudado,
    round(COALESCE(ven.total_facturado, 0.00) - COALESCE(pag.total_recaudado, 0.00), 2) AS cartera_pendiente,
    COALESCE(dev.casos_devolucion, 0::bigint) AS casos_devolucion
   FROM fdw_catalogo.sedes s
     LEFT JOIN inv_sede inv ON inv.id_sede = s.id_sede
     LEFT JOIN ven_sede ven ON ven.id_sede = s.id_sede
     LEFT JOIN ped_pend ped ON ped.id_sede = s.id_sede
     LEFT JOIN com_sede com ON com.id_sede = s.id_sede
     LEFT JOIN tra_sede tra ON tra.id_sede = s.id_sede
     LEFT JOIN pag_sede pag ON pag.id_sede = s.id_sede
     LEFT JOIN dev_sede dev ON dev.id_sede = s.id_sede;
```
</details>

<details><summary>Vista <code>vista_saldos_pendientes</code></summary>

```sql
 WITH pagos_conf AS (
         SELECT pagos.id_sede,
            pagos.id_pedido,
            sum(pagos.valor) AS total_pagado
           FROM fdw_ventas.pagos
          WHERE pagos.estado::text = 'CONFIRMADO'::text
          GROUP BY pagos.id_sede, pagos.id_pedido
        )
 SELECT pv.id_sede,
    pv.id_pedido,
    pv.fecha_pedido,
    pv.estado AS estado_pedido,
    pv.total_registrado,
    COALESCE(pc.total_pagado, 0.00) AS total_pagado,
    round(pv.total_registrado - COALESCE(pc.total_pagado, 0.00), 2) AS saldo_pendiente
   FROM fdw_ventas.pedidos_venta pv
     LEFT JOIN pagos_conf pc ON pc.id_sede = pv.id_sede AND pc.id_pedido = pv.id_pedido
  WHERE pv.estado::text <> 'ANULADO'::text AND (pv.total_registrado - COALESCE(pc.total_pagado, 0.00)) > 0::numeric;
```
</details>

<details><summary>Vista <code>vista_transferencias_en_transito</code></summary>

```sql
 SELECT t.id_transferencia,
    t.id_almacen_origen,
    ao.nombre AS almacen_origen,
    so.nombre AS sede_origen,
    t.id_almacen_destino,
    ad.nombre AS almacen_destino,
    sd.nombre AS sede_destino,
    t.fecha_solicitud,
    t.fecha_despacho,
    dt.id_producto,
    p.sku,
    p.nombre AS producto_nombre,
    dt.cantidad_enviada,
    '2026-10-31'::date - t.fecha_despacho AS dias_en_transito
   FROM fdw_inventarios.transferencias t
     JOIN fdw_inventarios.detalle_transferencia dt ON dt.id_transferencia = t.id_transferencia
     JOIN fdw_catalogo.almacenes ao ON ao.id_almacen = t.id_almacen_origen
     JOIN fdw_catalogo.sedes so ON so.id_sede = ao.id_sede
     JOIN fdw_catalogo.almacenes ad ON ad.id_almacen = t.id_almacen_destino
     JOIN fdw_catalogo.sedes sd ON sd.id_sede = ad.id_sede
     JOIN fdw_catalogo.productos p ON p.id_producto = dt.id_producto
  WHERE t.estado::text = 'DESPACHADA'::text AND t.fecha_recepcion IS NULL;
```
</details>

<details><summary>Vista <code>vista_ventas_mensuales_por_sede</code></summary>

```sql
 SELECT s.id_sede,
    s.nombre AS sede_nombre,
    EXTRACT(year FROM pv.fecha_pedido)::integer AS anio,
    EXTRACT(month FROM pv.fecha_pedido)::integer AS mes,
    to_char(pv.fecha_pedido::timestamp with time zone, 'YYYY-MM'::text) AS periodo,
    count(DISTINCT pv.id_pedido) AS total_pedidos,
    sum(dp.cantidad) AS unidades_vendidas,
    round(sum(dp.cantidad::numeric * dp.precio_unitario), 2) AS total_vendido
   FROM fdw_ventas.pedidos_venta pv
     JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
     JOIN fdw_ventas.detalle_pedido dp ON dp.id_sede = pv.id_sede AND dp.id_pedido = pv.id_pedido
  WHERE pv.estado::text = ANY (ARRAY['CONFIRMADO'::character varying, 'DESPACHADO'::character varying, 'ENTREGADO'::character varying]::text[])
  GROUP BY s.id_sede, s.nombre, (EXTRACT(year FROM pv.fecha_pedido)), (EXTRACT(month FROM pv.fecha_pedido)), (to_char(pv.fecha_pedido::timestamp with time zone, 'YYYY-MM'::text));
```
</details>

Privilegios de tabla (public y fdw_*):

| Rol | Relación | Privilegios |
|---|---|---|
| `r_auditor` | `fdw_catalogo.almacenes` | SELECT |
| `r_auditor` | `fdw_catalogo.categorias` | SELECT |
| `r_auditor` | `fdw_catalogo.clientes` | SELECT |
| `r_auditor` | `fdw_catalogo.producto_proveedor` | SELECT |
| `r_auditor` | `fdw_catalogo.productos` | SELECT |
| `r_auditor` | `fdw_catalogo.proveedores` | SELECT |
| `r_auditor` | `fdw_catalogo.sedes` | SELECT |
| `r_auditor` | `fdw_compras.detalle_orden_compra` | SELECT |
| `r_auditor` | `fdw_compras.detalle_recepcion` | SELECT |
| `r_auditor` | `fdw_compras.ordenes_compra` | SELECT |
| `r_auditor` | `fdw_compras.recepciones_compra` | SELECT |
| `r_auditor` | `fdw_compras.vista_compras_pendientes` | SELECT |
| `r_auditor` | `fdw_identidad.auditoria_accesos` | SELECT |
| `r_auditor` | `fdw_identidad.empleados` | SELECT |
| `r_auditor` | `fdw_inventarios.detalle_transferencia` | SELECT |
| `r_auditor` | `fdw_inventarios.inventarios` | SELECT |
| `r_auditor` | `fdw_inventarios.transferencias` | SELECT |
| `r_auditor` | `fdw_inventarios.v_inventarios` | SELECT |
| `r_auditor` | `fdw_inventarios.vista_transferencias_en_transito` | SELECT |
| `r_auditor` | `fdw_ventas.detalle_devolucion` | SELECT |
| `r_auditor` | `fdw_ventas.detalle_pedido` | SELECT |
| `r_auditor` | `fdw_ventas.devoluciones` | SELECT |
| `r_auditor` | `fdw_ventas.pagos` | SELECT |
| `r_auditor` | `fdw_ventas.pedidos_venta` | SELECT |
| `r_auditor` | `fdw_ventas.v_detalle_pedido` | SELECT |
| `r_auditor` | `fdw_ventas.v_pagos` | SELECT |
| `r_auditor` | `fdw_ventas.v_pedidos_venta` | SELECT |
| `r_auditor` | `fdw_ventas.vista_pedidos_pendientes` | SELECT |
| `r_auditor` | `fdw_ventas.vista_saldos_pendientes` | SELECT |
| `r_auditor` | `public.vista_alertas_reabastecimiento` | SELECT |
| `r_auditor` | `public.vista_compras_pendientes` | SELECT |
| `r_auditor` | `public.vista_devoluciones_por_producto` | SELECT |
| `r_auditor` | `public.vista_inventario_por_sede` | SELECT |
| `r_auditor` | `public.vista_pedidos_pendientes` | SELECT |
| `r_auditor` | `public.vista_productos_sin_inventario` | SELECT |
| `r_auditor` | `public.vista_reporte_corporativo` | SELECT |
| `r_auditor` | `public.vista_saldos_pendientes` | SELECT |
| `r_auditor` | `public.vista_transferencias_en_transito` | SELECT |
| `r_auditor` | `public.vista_ventas_mensuales_por_sede` | SELECT |

Privilegios por columna:
- `r_auditor → fdw_identidad.usuarios(estado)`
- `r_auditor → fdw_identidad.usuarios(fecha_creacion)`
- `r_auditor → fdw_identidad.usuarios(id_empleado)`
- `r_auditor → fdw_identidad.usuarios(id_usuario)`
- `r_auditor → fdw_identidad.usuarios(nombre_usuario)`
- `r_auditor → fdw_identidad.usuarios(rol)`

Servidores FDW y mapeos de usuario (sin opciones sensibles):

| Servidor | host | dbname | Mapeos para |
|---|---|---|---|
| `srv_catalogo` | `(réplica local)` | `e_catalogo` | neondb_owner |
| `srv_compras` | `(réplica local)` | `e_compras` | neondb_owner |
| `srv_identidad` | `(réplica local)` | `e_identidad` | neondb_owner |
| `srv_inventarios` | `(réplica local)` | `e_inventarios` | neondb_owner |
| `srv_ventas` | `(réplica local)` | `e_ventas` | neondb_owner |
