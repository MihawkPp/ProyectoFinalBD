-- =====================================================================
-- 09_app_tables_compras.sql  -  GENERADO por scripts/sql-editor.mjs; no editar a mano.
-- Fuente: db/09_app_tables.sql (servicio=compras).
--
-- Dónde: consola de Neon → proyecto empresa-compras → SQL Editor, rol neondb_owner.
-- Pega el archivo completo y ejecuta. Es idempotente (IF NOT EXISTS) y solo
-- crea tablas nuevas con prefijo app_; no toca las tablas del modelo.
-- Ejecútalo primero en la rama dev y luego en la rama que se publica.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- identidad: refresh tokens rotativos (se guarda solo el hash SHA-256)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- inventarios, compras, ventas: idempotencia de escrituras
--   inventarios: POST /internal/movimientos (clave determinista de la saga)
--   compras/ventas: header Idempotency-Key de los POST que crean documentos
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_idempotencia (
  clave           VARCHAR(200) NOT NULL,
  alcance         VARCHAR(60)  NOT NULL,          -- p. ej. 'POST /v1/pedidos' o 'movimientos'
  hash_solicitud  CHAR(64)     NOT NULL,          -- sha256 del cuerpo: misma clave + otro cuerpo => 422
  estado_http     SMALLINT     NOT NULL,
  respuesta       JSONB        NOT NULL,
  creada          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT pk_app_idempotencia PRIMARY KEY (clave),
  CONSTRAINT ck_app_idempotencia_http CHECK (estado_http BETWEEN 200 AND 599)
);
CREATE INDEX IF NOT EXISTS ix_app_idempotencia_creada ON app_idempotencia (creada);
COMMENT ON TABLE app_idempotencia IS
  'FUERA DEL MODELO EVALUADO. Soporte de la app: misma clave => misma respuesta, sin duplicar efectos.';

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
CREATE TABLE IF NOT EXISTS app_outbox (
  id_evento          BIGINT GENERATED ALWAYS AS IDENTITY,
  creado             TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  agregado           VARCHAR(30)  NOT NULL,        -- 'pedido', 'devolucion', 'recepcion'
  referencia         VARCHAR(100) NOT NULL,        -- p. ej. '1:25' (id_sede:id_pedido) o id_orden:id_recepcion
  operacion          VARCHAR(40)  NOT NULL,        -- p. ej. 'despachar', 'aprobar', 'recibir'
  destino            VARCHAR(30)  NOT NULL DEFAULT 'inventarios',
  clave_idempotencia VARCHAR(200) NOT NULL,
  payload            JSONB        NOT NULL,
  estado             VARCHAR(12)  NOT NULL DEFAULT 'PENDIENTE',
  intentos           INTEGER      NOT NULL DEFAULT 0,
  proximo_intento    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  ultimo_error       VARCHAR(500),
  CONSTRAINT pk_app_outbox PRIMARY KEY (id_evento),
  CONSTRAINT uq_app_outbox_clave UNIQUE (clave_idempotencia),
  CONSTRAINT ck_app_outbox_estado CHECK (estado IN ('PENDIENTE', 'PROCESANDO', 'COMPLETADO', 'FALLIDO')),
  CONSTRAINT ck_app_outbox_intentos CHECK (intentos >= 0)
);
CREATE INDEX IF NOT EXISTS ix_app_outbox_pendientes ON app_outbox (proximo_intento) WHERE estado IN ('PENDIENTE', 'PROCESANDO');
COMMENT ON TABLE app_outbox IS
  'FUERA DEL MODELO EVALUADO. Soporte de la app: registro de pasos de saga hacia inventarios y su reintento.';

COMMIT;

SELECT c.relname AS tabla_app, obj_description(c.oid, 'pg_class') AS comentario
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'app\_%'
ORDER BY 1;
