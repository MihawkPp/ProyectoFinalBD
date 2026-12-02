-- =====================================================================
-- 09_propuesta_owner_mapping.sql  -  PROPUESTA (no aplicar sin confirmación)
--
-- ⚠️  FUERA DEL MODELO EVALUADO. Pendiente de aprobación explícita.
--
-- Hoy las 10 vistas vista_* de empresa-reportes leen los proyectos remotos
-- como neondb_owner, porque postgres_fdw usa el USER MAPPING del DUEÑO de la
-- vista (06_reportes_neon.sql creó los mapeos FOR CURRENT_USER con
-- user 'neondb_owner'). Eso da a reportes, a través de las vistas, la
-- capacidad técnica de escribir en las 5 bases operativas.
--
-- Propuesta: en la rama de DESPLIEGUE, repuntar el mapeo del dueño al rol de
-- solo lectura svc_reportes_ro (creado por 09_service_roles_neon.sql en cada
-- proyecto operativo). Las 10 vistas siguen funcionando: no leen
-- usuarios.password_hash, y svc_reportes_ro tiene SELECT en todo lo demás.
--
-- Efecto lateral a valorar: las consultas de 08 bloque A y 10_verificacion
-- ejecutadas como neondb_owner pasarían a leer como svc_reportes_ro
-- (funcionan igual; solo cambia la identidad remota).
-- Reversión: el mismo comando con user 'neondb_owner' y su contraseña.
--
--   psql "$DATABASE_URL_REPORTES_DIRECT" -v confirmar=si \
--     -v ro_catalogo=... -v ro_identidad=... -v ro_inventarios=... -v ro_compras=... -v ro_ventas=... \
--     -f db/09_propuesta_owner_mapping.sql
-- =====================================================================
\set ON_ERROR_STOP on
\if :{?confirmar}
\else
  \echo 'Propuesta no aplicada: requiere -v confirmar=si (y aprobación previa del responsable).'
  \quit
\endif

BEGIN;
SELECT format('ALTER USER MAPPING FOR CURRENT_USER SERVER %I OPTIONS (SET user %L, SET password %L)', s, 'svc_reportes_ro', p)
FROM (VALUES ('srv_catalogo',    :'ro_catalogo'),
             ('srv_identidad',   :'ro_identidad'),
             ('srv_inventarios', :'ro_inventarios'),
             ('srv_compras',     :'ro_compras'),
             ('srv_ventas',      :'ro_ventas')) AS m(s, p) \gexec
-- Las 10 vistas deben seguir respondiendo
SELECT 'vista_reporte_corporativo' AS vista, count(*) FROM vista_reporte_corporativo
UNION ALL SELECT 'vista_pedidos_pendientes', count(*) FROM vista_pedidos_pendientes;
COMMIT;
