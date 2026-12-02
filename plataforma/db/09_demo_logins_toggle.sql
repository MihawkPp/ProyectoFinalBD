-- =====================================================================
-- 09_demo_logins_toggle.sql  -  Enciende / apaga los 12 logins académicos
--
-- ⚠️  FUERA DEL MODELO EVALUADO. No modifica 00_roles_neon.sql: solo cambia
--     el atributo LOGIN de los roles u_* que ese script crea.
--
-- Por qué: 00_roles_neon.sql crea 12 roles u_* con contraseñas publicadas en
-- el repositorio (incluido u_admin con CREATEROLE) y los endpoints de Neon son
-- públicos. Antes de publicar la aplicación se APAGAN en los 6 proyectos; se
-- encienden solo durante la demostración académica.
--
-- Uso (cadena DIRECTA de neondb_owner; repetir en los 6 proyectos):
--   Apagar:   psql "$URL_DIRECT" -v estado=OFF -f db/09_demo_logins_toggle.sql
--   Encender: psql "$URL_DIRECT" -v estado=ON  -f db/09_demo_logins_toggle.sql
--             (conserva las contraseñas documentadas en el README)
--   Encender con caducidad automática (recomendado):
--             psql "$URL_DIRECT" -v estado=ON -v hasta=2026-12-15 -f db/09_demo_logins_toggle.sql
--   Encender rotando la contraseña de los 12 roles:
--             psql "$URL_DIRECT" -v estado=ON -v pwd="$DEMO_PASSWORD" -f db/09_demo_logins_toggle.sql
--
-- Nota: apagar no corta las sesiones ya abiertas; el script las termina
-- (pg_terminate_backend) para los roles u_*.
-- =====================================================================
\set ON_ERROR_STOP on
\set QUIET on

\if :{?estado}
\else
  \echo 'Falta -v estado=ON|OFF'
  \quit
\endif
SELECT upper(:'estado') = 'ON' AS encender, upper(:'estado') IN ('ON', 'OFF') AS valido \gset
\if :valido
\else
  \echo 'estado debe ser ON u OFF'
  \quit
\endif

BEGIN;
CREATE TEMP TABLE demo_roles (rolname text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO demo_roles VALUES
  ('u_admin'), ('u_gerente'), ('u_compras'), ('u_auditor'),
  ('u_inv_norte'), ('u_inv_sur'), ('u_inv_occidente'), ('u_inv_distribucion'),
  ('u_vend_norte'), ('u_vend_sur'), ('u_vend_occidente'), ('u_vend_distribucion');

\if :encender
  SELECT format('ALTER ROLE %I LOGIN', d.rolname) FROM demo_roles d JOIN pg_roles r USING (rolname) \gexec
  \if :{?pwd}
    SELECT length(:'pwd') >= 12 AS pwd_ok \gset
    \if :pwd_ok
      SELECT format('ALTER ROLE %I PASSWORD %L', d.rolname, :'pwd') FROM demo_roles d JOIN pg_roles r USING (rolname) \gexec
    \else
      \echo 'pwd debe tener al menos 12 caracteres. Se revierte.'
      ROLLBACK;
      \quit
    \endif
  \endif
  \if :{?hasta}
    SELECT format('ALTER ROLE %I VALID UNTIL %L', d.rolname, (:'hasta')::date::text || ' 23:59:59-05')
    FROM demo_roles d JOIN pg_roles r USING (rolname) \gexec
  \else
    SELECT format('ALTER ROLE %I VALID UNTIL %L', d.rolname, 'infinity') FROM demo_roles d JOIN pg_roles r USING (rolname) \gexec
  \endif
\else
  SELECT format('ALTER ROLE %I NOLOGIN', d.rolname) FROM demo_roles d JOIN pg_roles r USING (rolname) \gexec
  SELECT count(pg_terminate_backend(a.pid)) AS sesiones_cerradas
  FROM pg_stat_activity a JOIN demo_roles d ON d.rolname = a.usename
  WHERE a.pid <> pg_backend_pid() \gset
  \echo 'Sesiones u_* cerradas:' :sesiones_cerradas
\endif

\unset QUIET
SELECT r.rolname, r.rolcanlogin AS puede_iniciar_sesion, r.rolvaliduntil AS valido_hasta
FROM pg_roles r JOIN demo_roles d USING (rolname)
ORDER BY 1;
COMMIT;
