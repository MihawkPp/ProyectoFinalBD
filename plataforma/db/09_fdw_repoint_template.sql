-- =====================================================================
-- 09_fdw_repoint_template.sql  -  Repunta los servidores FDW de una RAMA
--                                 de empresa-reportes hacia las ramas
--                                 equivalentes de los otros 5 proyectos
--
-- ⚠️  FUERA DEL MODELO EVALUADO. No modifica 06_reportes_neon.sql: solo
--     cambia opciones de servidores/mapeos ya creados, en una rama.
--
-- Por qué: una rama (dev/test) de empresa-reportes hereda los CREATE SERVER
-- de main, cuyo host es el endpoint de la rama MAIN de cada proyecto.
-- Sin este repunte, reportes@dev leería datos de main, no los de dev.
--
-- NO ejecutar contra la rama main de empresa-reportes (el script lo impide
-- si se pasa -v rama=main). Lo invoca scripts/branches.sh; uso manual:
--
--   psql "$DATABASE_URL_REPORTES_DIRECT" -v rama=dev \
--     -v host_catalogo=ep-xxx-pooler.c-15.us-east-1.aws.neon.tech \
--     -v host_identidad=... -v host_inventarios=... -v host_compras=... -v host_ventas=... \
--     -f db/09_fdw_repoint_template.sql
--
-- Opcionales (las ramas heredan roles y contraseñas de main, así que
-- normalmente NO hacen falta):
--   -v owner_pwd_<servicio>=...   contraseña de neondb_owner en ese proyecto
--   -v ro_pwd_<servicio>=...      contraseña de svc_reportes_ro (mapeo de svc_reportes)
-- Nunca se imprimen.
-- =====================================================================
\set ON_ERROR_STOP on
\set QUIET on

\if :{?rama}
\else
  \echo 'Falta -v rama=<dev|test|...>'
  \quit
\endif
SELECT :'rama' = 'main' AS es_main \gset
\if :es_main
  \echo 'Rechazado: este script no se ejecuta sobre la rama main.'
  \quit
\endif

\if :{?host_catalogo}
\else
  \echo 'Faltan -v host_catalogo, host_identidad, host_inventarios, host_compras, host_ventas'
  \quit
\endif

BEGIN;

-- ---------- 1. Hosts de los servidores ----------
SELECT format('ALTER SERVER %I OPTIONS (SET host %L)', s, h)
FROM (VALUES ('srv_catalogo',    :'host_catalogo'),
             ('srv_identidad',   :'host_identidad'),
             ('srv_inventarios', :'host_inventarios'),
             ('srv_compras',     :'host_compras'),
             ('srv_ventas',      :'host_ventas')) AS v(s, h)
WHERE h ~ '^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$' \gexec

-- Validación: los 5 servidores quedaron con un host de Neon válido
SELECT count(*) = 5 AS hosts_ok
FROM pg_foreign_server s, unnest(s.srvoptions) o
WHERE s.srvname IN ('srv_catalogo','srv_identidad','srv_inventarios','srv_compras','srv_ventas')
  AND o IN ('host=' || :'host_catalogo', 'host=' || :'host_identidad', 'host=' || :'host_inventarios',
            'host=' || :'host_compras',  'host=' || :'host_ventas') \gset
\if :hosts_ok
\else
  \echo 'Algún host no es válido (se espera ep-...neon.tech). Se revierte.'
  ROLLBACK;
  \quit
\endif

-- ---------- 2. Contraseñas opcionales del mapeo del dueño ----------
\if :{?owner_pwd_catalogo}
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER srv_catalogo OPTIONS (SET password %L)', :'owner_pwd_catalogo') \gexec
\endif
\if :{?owner_pwd_identidad}
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER srv_identidad OPTIONS (SET password %L)', :'owner_pwd_identidad') \gexec
\endif
\if :{?owner_pwd_inventarios}
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER srv_inventarios OPTIONS (SET password %L)', :'owner_pwd_inventarios') \gexec
\endif
\if :{?owner_pwd_compras}
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER srv_compras OPTIONS (SET password %L)', :'owner_pwd_compras') \gexec
\endif
\if :{?owner_pwd_ventas}
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER srv_ventas OPTIONS (SET password %L)', :'owner_pwd_ventas') \gexec
\endif

-- ---------- 3. Contraseñas opcionales del mapeo de svc_reportes ----------
\if :{?ro_pwd_catalogo}
SELECT format('ALTER USER MAPPING FOR svc_reportes SERVER srv_catalogo OPTIONS (SET password %L)', :'ro_pwd_catalogo') \gexec
\endif
\if :{?ro_pwd_identidad}
SELECT format('ALTER USER MAPPING FOR svc_reportes SERVER srv_identidad OPTIONS (SET password %L)', :'ro_pwd_identidad') \gexec
\endif
\if :{?ro_pwd_inventarios}
SELECT format('ALTER USER MAPPING FOR svc_reportes SERVER srv_inventarios OPTIONS (SET password %L)', :'ro_pwd_inventarios') \gexec
\endif
\if :{?ro_pwd_compras}
SELECT format('ALTER USER MAPPING FOR svc_reportes SERVER srv_compras OPTIONS (SET password %L)', :'ro_pwd_compras') \gexec
\endif
\if :{?ro_pwd_ventas}
SELECT format('ALTER USER MAPPING FOR svc_reportes SERVER srv_ventas OPTIONS (SET password %L)', :'ro_pwd_ventas') \gexec
\endif

COMMIT;

-- ---------- 4. Verificación (sin contraseñas) ----------
\unset QUIET
SELECT s.srvname,
       (SELECT split_part(o, '=', 2) FROM unnest(s.srvoptions) o WHERE o LIKE 'host=%') AS host,
       (SELECT string_agg(m.usename, ', ' ORDER BY m.usename) FROM pg_user_mappings m WHERE m.srvid = s.oid) AS mapeos
FROM pg_foreign_server s ORDER BY 1;
-- Prueba de vida: una fila por servidor (despierta los cómputos de la rama)
SELECT 'catalogo' AS origen, count(*) AS sedes FROM fdw_catalogo.sedes
UNION ALL SELECT 'identidad', count(*) FROM fdw_identidad.empleados
UNION ALL SELECT 'inventarios', count(*) FROM fdw_inventarios.transferencias
UNION ALL SELECT 'compras', count(*) FROM fdw_compras.ordenes_compra
UNION ALL SELECT 'ventas', count(*) FROM fdw_ventas.pedidos_venta;
