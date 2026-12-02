-- =====================================================================
-- 09_app_tables_inventarios.sql  -  GENERADO por scripts/sql-editor.mjs; no editar a mano.
-- Fuente: db/09_app_tables.sql (servicio=inventarios).
--
-- Dónde: consola de Neon → proyecto empresa-inventarios → SQL Editor, rol neondb_owner.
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
CREATE TABLE IF NOT EXISTS app_movimientos (
  id_movimiento         BIGINT GENERATED ALWAYS AS IDENTITY,
  fecha                 TIMESTAMPTZ  NOT NULL DEFAULT now(),
  tipo                  VARCHAR(10)  NOT NULL,
  id_sede               SMALLINT     NOT NULL,
  id_almacen            INTEGER      NOT NULL,
  id_producto           INTEGER      NOT NULL,
  cantidad              INTEGER      NOT NULL,     -- con signo: + entra, - sale
  existencia_resultante INTEGER      NOT NULL,
  referencia            VARCHAR(100) NOT NULL,     -- p. ej. 'pedido:1:25:despacho', 'transferencia:12:recepcion'
  clave_idempotencia    VARCHAR(200),
  motivo                VARCHAR(255),
  id_usuario            INTEGER,                   -- usuario de identidad (sin FK: otra base)
  CONSTRAINT pk_app_movimientos PRIMARY KEY (id_movimiento),
  CONSTRAINT fk_app_movimientos_idem FOREIGN KEY (clave_idempotencia) REFERENCES app_idempotencia (clave),
  CONSTRAINT ck_app_movimientos_tipo CHECK (tipo IN ('ENTRADA', 'SALIDA', 'AJUSTE')),
  CONSTRAINT ck_app_movimientos_signo CHECK (
    (tipo = 'ENTRADA' AND cantidad > 0) OR (tipo = 'SALIDA' AND cantidad < 0) OR (tipo = 'AJUSTE' AND cantidad <> 0)),
  CONSTRAINT ck_app_movimientos_resultante CHECK (existencia_resultante >= 0),
  CONSTRAINT ck_app_movimientos_motivo CHECK (tipo <> 'AJUSTE' OR length(btrim(coalesce(motivo, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS ix_app_movimientos_producto ON app_movimientos (id_almacen, id_producto, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_app_movimientos_referencia ON app_movimientos (referencia);
COMMENT ON TABLE app_movimientos IS
  'FUERA DEL MODELO EVALUADO. Soporte de la app: kardex de entradas, salidas y ajustes hechos por la aplicación.';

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
