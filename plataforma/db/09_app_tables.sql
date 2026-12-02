-- =====================================================================
-- 09_app_tables.sql  -  Tablas de soporte de la APLICACIÓN (prefijo app_)
--
-- ⚠️  FUERA DEL MODELO EVALUADO. Estas tablas no forman parte del diseño
--     académico (scripts 00–08, 10, 99). Existen solo para que los
--     microservicios funcionen de forma segura: idempotencia, kardex de
--     movimientos, refresh tokens rotativos y outbox de sagas.
--     No alteran ninguna tabla existente; solo se crean tablas nuevas.
--
-- Se ejecuta UNA VEZ por proyecto operativo, con la cadena DIRECTA
-- (sin -pooler) del rol dueño (neondb_owner), y siempre primero en dev/test:
--
--   psql "$DATABASE_URL_IDENTIDAD_DIRECT"   -v servicio=identidad   -f db/09_app_tables.sql
--   psql "$DATABASE_URL_INVENTARIOS_DIRECT" -v servicio=inventarios -f db/09_app_tables.sql
--   psql "$DATABASE_URL_COMPRAS_DIRECT"     -v servicio=compras     -f db/09_app_tables.sql
--   psql "$DATABASE_URL_VENTAS_DIRECT"      -v servicio=ventas      -f db/09_app_tables.sql
--
-- (catalogo y reportes no necesitan tablas app_.)
-- Idempotente: usa IF NOT EXISTS. Ejecutar ANTES de 09_service_roles_neon.sql.
-- =====================================================================
\set ON_ERROR_STOP on

\if :{?servicio}
\else
  \echo 'Falta -v servicio=<identidad|inventarios|compras|ventas>'
  \quit
\endif

SELECT :'servicio' = 'identidad'   AS es_identidad,
       :'servicio' = 'inventarios' AS es_inventarios,
       :'servicio' IN ('compras', 'ventas', 'inventarios') AS usa_idempotencia,
       :'servicio' IN ('compras', 'ventas') AS usa_outbox,
       :'servicio' IN ('identidad', 'inventarios', 'compras', 'ventas') AS valido
\gset

\if :valido
\else
  \echo 'servicio no válido (se esperaba identidad, inventarios, compras o ventas)'
  \quit
\endif

BEGIN;

-- ---------------------------------------------------------------------
-- identidad: refresh tokens rotativos (se guarda solo el hash SHA-256)
-- ---------------------------------------------------------------------
\if :es_identidad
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
\endif

-- ---------------------------------------------------------------------
-- inventarios, compras, ventas: idempotencia de escrituras
--   inventarios: POST /internal/movimientos (clave determinista de la saga)
--   compras/ventas: header Idempotency-Key de los POST que crean documentos
-- ---------------------------------------------------------------------
\if :usa_idempotencia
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
\endif

-- ---------------------------------------------------------------------
-- inventarios: kardex de movimientos hechos por la app
--   (los datos sembrados NO tienen kardex: no se reconcilian)
-- ---------------------------------------------------------------------
\if :es_inventarios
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
\endif

-- ---------------------------------------------------------------------
-- compras, ventas: outbox de sagas hacia inventarios
--   1) se inserta PENDIENTE (commit) antes de llamar a inventarios
--   2) se llama a inventarios con clave_idempotencia
--   3) en la transacción local que cambia el estado, se marca COMPLETADO
--   Si 3) falla, un proceso de reintento repite 2) (idempotente) y 3).
-- ---------------------------------------------------------------------
\if :usa_outbox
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
\endif

COMMIT;

SELECT c.relname AS tabla_app, obj_description(c.oid, 'pg_class') AS comentario
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'app\_%'
ORDER BY 1;
