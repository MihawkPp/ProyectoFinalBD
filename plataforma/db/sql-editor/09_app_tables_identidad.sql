-- =====================================================================
-- 09_app_tables_identidad.sql  -  GENERADO por scripts/sql-editor.mjs; no editar a mano.
-- Fuente: db/09_app_tables.sql (servicio=identidad).
--
-- Dónde: consola de Neon → proyecto empresa-identidad → SQL Editor, rol neondb_owner.
-- Pega el archivo completo y ejecuta. Es idempotente (IF NOT EXISTS) y solo
-- crea tablas nuevas con prefijo app_; no toca las tablas del modelo.
-- Ejecútalo primero en la rama dev y luego en la rama que se publica.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- identidad: refresh tokens rotativos (se guarda solo el hash SHA-256)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_refresh_tokens (
  jti             UUID         NOT NULL,
  id_usuario      INTEGER      NOT NULL,
  familia         UUID         NOT NULL,          -- cadena de rotación; reutilizar un token revoca toda la familia
  token_hash      CHAR(64)     NOT NULL,          -- sha256 hex del token opaco entregado en la cookie
  emitido         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  expira          TIMESTAMPTZ  NOT NULL,
  revocado        TIMESTAMPTZ,
  motivo_revocado VARCHAR(20),
  reemplazado_por UUID,
  ip              VARCHAR(45),
  user_agent      VARCHAR(255),
  CONSTRAINT pk_app_refresh_tokens PRIMARY KEY (jti),
  CONSTRAINT uq_app_refresh_tokens_hash UNIQUE (token_hash),
  CONSTRAINT fk_app_refresh_tokens_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario),
  CONSTRAINT ck_app_refresh_tokens_expira CHECK (expira > emitido),
  CONSTRAINT ck_app_refresh_tokens_motivo CHECK (
    motivo_revocado IS NULL OR motivo_revocado IN ('LOGOUT', 'ROTADO', 'REUSO', 'ADMIN', 'INACTIVO'))
);
CREATE INDEX IF NOT EXISTS ix_app_refresh_tokens_usuario ON app_refresh_tokens (id_usuario) WHERE revocado IS NULL;
CREATE INDEX IF NOT EXISTS ix_app_refresh_tokens_familia ON app_refresh_tokens (familia);
COMMENT ON TABLE app_refresh_tokens IS
  'FUERA DEL MODELO EVALUADO. Soporte de la app: refresh tokens rotativos (hash), para que logout invalide realmente.';

-- ---------------------------------------------------------------------
-- inventarios, compras, ventas: idempotencia de escrituras
--   inventarios: POST /internal/movimientos (clave determinista de la saga)
--   compras/ventas: header Idempotency-Key de los POST que crean documentos
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- inventarios: kardex de movimientos hechos por la app
--   (los datos sembrados NO tienen kardex: no se reconcilian)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- compras, ventas: outbox de sagas hacia inventarios
--   1) se inserta PENDIENTE (commit) antes de llamar a inventarios
--   2) se llama a inventarios con clave_idempotencia
--   3) en la transacción local que cambia el estado, se marca COMPLETADO
--   Si 3) falla, un proceso de reintento repite 2) (idempotente) y 3).
-- ---------------------------------------------------------------------

COMMIT;

SELECT c.relname AS tabla_app, obj_description(c.oid, 'pg_class') AS comentario
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'app\_%'
ORDER BY 1;
