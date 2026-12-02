-- =====================================================================
-- 09_service_roles_neon.sql  -  Cuentas de servicio con mínimo privilegio
--
-- ⚠️  FUERA DEL MODELO EVALUADO. Los roles r_* / u_* de 00_roles_neon.sql
--     son la matriz académica. Estos roles svc_* son los que usa la
--     APLICACIÓN en tiempo de ejecución; neondb_owner no se usa desde la app.
--
-- Plantilla única: se ejecuta una vez por proyecto, con la cadena DIRECTA
-- (sin -pooler) de neondb_owner, primero en dev/test. Las contraseñas llegan
-- por parámetro (nunca fijas) y se insertan con format(%L) + \gexec.
-- Genera contraseñas fuertes, p. ej.:  openssl rand -base64 30 | tr -d '/+='
--
-- Proyectos operativos (crea svc_<servicio> y svc_reportes_ro):
--   psql "$DATABASE_URL_CATALOGO_DIRECT" -v servicio=catalogo \
--        -v pwd="$SVC_CATALOGO_PASSWORD" -v pwd_ro="$SVC_REPORTES_RO_PASSWORD_CATALOGO" \
--        -f db/09_service_roles_neon.sql
--   (igual para identidad, inventarios, compras, ventas)
--
-- Proyecto reportes (crea svc_reportes, sus grants y un USER MAPPING propio
-- por servidor FDW que apunta a svc_reportes_ro del proyecto remoto):
--   psql "$DATABASE_URL_REPORTES_DIRECT" -v servicio=reportes -v pwd="$SVC_REPORTES_PASSWORD" \
--        -v ro_catalogo="$SVC_REPORTES_RO_PASSWORD_CATALOGO" -v ro_identidad="..." \
--        -v ro_inventarios="..." -v ro_compras="..." -v ro_ventas="..." \
--        -f db/09_service_roles_neon.sql
--
-- Requisitos: en inventarios, compras, ventas e identidad, ejecutar antes
-- 09_app_tables.sql. En reportes, ejecutar antes este script en los 5
-- proyectos operativos (para que exista svc_reportes_ro).
-- Idempotente: si el rol existe, actualiza contraseña y vuelve a otorgar.
-- Nunca otorga DELETE, TRUNCATE ni DDL.
-- =====================================================================
\set ON_ERROR_STOP on
\set QUIET on

\if :{?servicio}
\else
  \echo 'Falta -v servicio=<catalogo|identidad|inventarios|compras|ventas|reportes>'
  \quit
\endif
\if :{?pwd}
\else
  \echo 'Falta -v pwd=<contraseña de svc_<servicio>>'
  \quit
\endif

SELECT :'servicio' IN ('catalogo','identidad','inventarios','compras','ventas','reportes') AS valido,
       :'servicio' = 'reportes' AS es_reportes,
       :'servicio' = 'identidad' AS es_identidad,
       'svc_' || :'servicio' AS rol_svc,
       length(:'pwd') >= 16 AS pwd_ok
\gset
\if :valido
\else
  \echo 'servicio no válido'
  \quit
\endif
\if :pwd_ok
\else
  \echo 'La contraseña de svc_* debe tener al menos 16 caracteres'
  \quit
\endif

BEGIN;

-- ---------- 1. Rol de servicio svc_<servicio> ----------
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD %L',
              :'rol_svc', :'pwd')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'rol_svc') \gexec
SELECT format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD %L',
              :'rol_svc', :'pwd')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'rol_svc') \gexec
-- Límites de seguridad por rol (aplican al abrir la conexión del servidor)
SELECT format('ALTER ROLE %I SET statement_timeout = %L', :'rol_svc', '20s') \gexec
SELECT format('ALTER ROLE %I SET idle_in_transaction_session_timeout = %L', :'rol_svc', '30s') \gexec
SELECT format('ALTER ROLE %I SET search_path = public', :'rol_svc') \gexec

-- Punto de partida limpio: sin privilegios sobre public más allá de USAGE
SELECT format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', :'rol_svc') \gexec
SELECT format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', :'rol_svc') \gexec
SELECT format('REVOKE CREATE ON SCHEMA public FROM %I', :'rol_svc') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'rol_svc') \gexec

\if :es_reportes
-- =====================================================================
-- 2R. empresa-reportes: svc_reportes (solo lectura)
-- =====================================================================
SELECT format('GRANT USAGE ON SCHEMA %s TO svc_reportes',
              'fdw_catalogo, fdw_identidad, fdw_inventarios, fdw_compras, fdw_ventas') \gexec
-- Vistas corporativas (public) y tablas foráneas usadas por el laboratorio SQL
GRANT SELECT ON ALL TABLES IN SCHEMA public, fdw_catalogo, fdw_inventarios, fdw_compras, fdw_ventas TO svc_reportes;
-- Identidad: nunca password_hash
GRANT SELECT ON fdw_identidad.empleados, fdw_identidad.auditoria_accesos TO svc_reportes;
GRANT SELECT (id_usuario, id_empleado, nombre_usuario, rol, estado, fecha_creacion)
  ON fdw_identidad.usuarios TO svc_reportes;

-- Mapeo propio por servidor: las consultas directas a fdw_* lo necesitan.
-- (las vistas usan el mapeo de su dueño; ver 09_propuesta_owner_mapping.sql)
\if :{?ro_catalogo}
\else
  \echo 'Faltan -v ro_catalogo/ro_identidad/ro_inventarios/ro_compras/ro_ventas (contraseñas de svc_reportes_ro)'
  \quit
\endif
DROP USER MAPPING IF EXISTS FOR svc_reportes SERVER srv_catalogo;
DROP USER MAPPING IF EXISTS FOR svc_reportes SERVER srv_identidad;
DROP USER MAPPING IF EXISTS FOR svc_reportes SERVER srv_inventarios;
DROP USER MAPPING IF EXISTS FOR svc_reportes SERVER srv_compras;
DROP USER MAPPING IF EXISTS FOR svc_reportes SERVER srv_ventas;
SELECT format('CREATE USER MAPPING FOR svc_reportes SERVER %I OPTIONS (user %L, password %L)', s, 'svc_reportes_ro', p)
FROM (VALUES ('srv_catalogo',    :'ro_catalogo'),
             ('srv_identidad',   :'ro_identidad'),
             ('srv_inventarios', :'ro_inventarios'),
             ('srv_compras',     :'ro_compras'),
             ('srv_ventas',      :'ro_ventas')) AS m(s, p) \gexec

\else
-- =====================================================================
-- 2. Proyectos operativos: tablas propias + app_* (SELECT/INSERT/UPDATE)
-- =====================================================================
SELECT :'servicio' = 'catalogo'    AS es_catalogo,
       :'servicio' = 'inventarios' AS es_inventarios,
       :'servicio' = 'compras'     AS es_compras,
       :'servicio' = 'ventas'      AS es_ventas
\gset

\if :es_catalogo
GRANT SELECT, INSERT, UPDATE ON sedes, almacenes, categorias, productos, proveedores, producto_proveedor, clientes
  TO svc_catalogo;
\endif

\if :es_identidad
GRANT SELECT, INSERT, UPDATE ON empleados, usuarios, app_refresh_tokens TO svc_identidad;
-- La auditoría es de solo anexar: el servicio inserta y consulta, nunca modifica (REVOKE por si el script ya corrió antes).
REVOKE UPDATE, DELETE, TRUNCATE ON auditoria_accesos FROM svc_identidad;
GRANT SELECT, INSERT ON auditoria_accesos TO svc_identidad;
\endif

\if :es_inventarios
-- Privilegios sobre la tabla padre: el acceso por la padre cubre las particiones.
GRANT SELECT, INSERT, UPDATE ON inventarios, transferencias, detalle_transferencia,
  app_idempotencia, app_movimientos TO svc_inventarios;
GRANT SELECT ON v_inventarios, vista_transferencias_en_transito TO svc_inventarios;
\endif

\if :es_compras
GRANT SELECT, INSERT, UPDATE ON ordenes_compra, detalle_orden_compra, recepciones_compra, detalle_recepcion,
  app_idempotencia, app_outbox TO svc_compras;
GRANT SELECT ON vista_compras_pendientes TO svc_compras;
\endif

\if :es_ventas
GRANT SELECT, INSERT, UPDATE ON pedidos_venta, detalle_pedido, pagos, devoluciones, detalle_devolucion,
  app_idempotencia, app_outbox TO svc_ventas;
-- Las vistas locales son security_invoker: requieren SELECT en las tablas (otorgado arriba)
GRANT SELECT ON v_pedidos_venta, v_detalle_pedido, v_pagos, vista_pedidos_pendientes, vista_saldos_pendientes
  TO svc_ventas;
\endif

-- Secuencias (seq_pedido, seq_pago e identidades): solo USAGE/SELECT, nunca UPDATE (setval)
SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', :'rol_svc') \gexec

-- =====================================================================
-- 3. svc_reportes_ro: lectura remota para el FDW de empresa-reportes
-- =====================================================================
\if :{?pwd_ro}
SELECT length(:'pwd_ro') >= 16 AS pwd_ro_ok \gset
\if :pwd_ro_ok
SELECT format('CREATE ROLE svc_reportes_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD %L', :'pwd_ro')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'svc_reportes_ro') \gexec
SELECT format('ALTER ROLE svc_reportes_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD %L', :'pwd_ro')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'svc_reportes_ro') \gexec
ALTER ROLE svc_reportes_ro SET default_transaction_read_only = on;
ALTER ROLE svc_reportes_ro SET statement_timeout = '20s';
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM svc_reportes_ro;
REVOKE CREATE ON SCHEMA public FROM svc_reportes_ro;
GRANT USAGE ON SCHEMA public TO svc_reportes_ro;

\if :es_identidad
GRANT SELECT ON empleados, auditoria_accesos TO svc_reportes_ro;
GRANT SELECT (id_usuario, id_empleado, nombre_usuario, rol, estado, fecha_creacion) ON usuarios TO svc_reportes_ro;
\else
-- Todas las tablas y vistas del modelo (sin app_*: no las importa reportes)
SELECT format('GRANT SELECT ON %s TO svc_reportes_ro', string_agg(format('%I', c.relname), ', ' ORDER BY c.relname))
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v') AND NOT c.relispartition
  AND c.relname NOT LIKE 'app\_%' \gexec
\endif
\else
  \echo 'pwd_ro debe tener al menos 16 caracteres'
  \quit
\endif
\else
  \echo 'Aviso: sin -v pwd_ro no se crea svc_reportes_ro en este proyecto.'
\endif
\endif

COMMIT;

-- ---------- 4. Verificación (no imprime contraseñas) ----------
\unset QUIET
SELECT r.rolname, r.rolcanlogin, r.rolsuper, r.rolcreaterole, r.rolconnlimit
FROM pg_roles r WHERE r.rolname LIKE 'svc\_%' ORDER BY 1;

SELECT grantee, table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privilegios
FROM information_schema.role_table_grants
WHERE grantee LIKE 'svc\_%'
GROUP BY grantee, table_schema, table_name
ORDER BY grantee, table_name;
