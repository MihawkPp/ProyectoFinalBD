# Manual de instalación

Esta guía instala la plataforma de cero: las 6 bases de datos en Neon, el monorepo, los microservicios, el gateway y la aplicación web. Está escrita para Windows con PowerShell (por ejemplo, la terminal de VS Code). En Linux/macOS los comandos son los mismos salvo donde se indica.

> **Reglas de seguridad que aplican en toda la guía**
>
> - Ninguna contraseña ni cadena de conexión va al repositorio. Todo vive en `.env` (que está en `.gitignore`) o en copias locales de los scripts que no se suben.
> - La aplicación y las pruebas escriben **solo en ramas `dev` o `test`** de Neon, nunca en `produccion`.
> - Los scripts `db/00`–`db/08`, `db/10` y `db/99` son el modelo evaluado: **no se editan** (se verifica con `pnpm db:integrity`). Cuando hay que poner hosts o contraseñas, se trabaja sobre una copia local.
> - No publiques la aplicación con los logins de demostración activos (ver [§10](#10-antes-de-publicar)).

## Índice

1. [Requisitos](#1-requisitos)
2. [Proyectos en Neon](#2-proyectos-en-neon)
3. [Cargar los scripts en `produccion`](#3-cargar-los-scripts-en-produccion)
4. [Base de reportes (empresa-reportes, con FDW)](#4-base-de-reportes-empresa-reportes-con-fdw)
5. [Ramas `dev` y tablas de la aplicación](#5-ramas-dev-y-tablas-de-la-aplicación)
6. [Instalar el monorepo](#6-instalar-el-monorepo)
7. [Configurar `.env`](#7-configurar-env)
8. [Arrancar servicios, gateway y web](#8-arrancar-servicios-gateway-y-web)
9. [Verificar la instalación](#9-verificar-la-instalación)
10. [Antes de publicar](#10-antes-de-publicar)
11. [Actualizar a una nueva fase](#11-actualizar-a-una-nueva-fase)
12. [Errores comunes](#12-errores-comunes)

---

## 1. Requisitos

| Herramienta | Versión                     | Cómo comprobar    |
| ----------- | --------------------------- | ----------------- |
| Node.js     | 22 o superior (24 funciona) | `node -v`         |
| pnpm        | 10.28.0                     | `pnpm -v`         |
| Cuenta Neon | plan gratuito sirve         | console.neon.tech |
| Git         | opcional                    | `git --version`   |

Instalar pnpm (desde una terminal normal):

```powershell
npm install -g pnpm@10.28.0
```

> `corepack enable` suele fallar en Windows con `EPERM` si la terminal no es de administrador. Usa la instalación con `npm` de arriba y no hace falta corepack.

Opcional para tareas avanzadas (ramas por CLI, `psql`): `psql` 16+ y `neonctl` (`npm install -g neonctl`). Esta guía usa solo el **SQL Editor** de la consola de Neon, así que no son obligatorios.

## 2. Proyectos en Neon

Crea **seis proyectos** en la misma cuenta, todos con la misma configuración:

| Proyecto              | Servicio que lo usa | Puerto local |
| --------------------- | ------------------- | ------------ |
| `empresa-catalogo`    | catalogo            | 4001         |
| `empresa-identidad`   | identidad           | 4002         |
| `empresa-inventarios` | inventarios         | 4003         |
| `empresa-compras`     | compras             | 4004         |
| `empresa-ventas`      | ventas              | 4005         |
| `empresa-reportes`    | reportes            | 4006         |

Configuración de cada proyecto:

- **Postgres 17**, proveedor **AWS**, región **us-east-1** (la misma en los seis; reportes se conecta a los demás y la latencia importa).
- Base de datos `neondb` (la que trae por defecto) y rol `neondb_owner`.
- Sin funciones extra (Neon Auth, etc.).
- Renombra la rama principal a **`produccion`** (Branches → rama principal → Rename). El resto de la guía la llama así.

## 3. Cargar los scripts en `produccion`

Todo se hace en **SQL Editor** de cada proyecto, con la rama `produccion` seleccionada y el rol `neondb_owner`. Pega el archivo completo y ejecuta. Los bloques `DO $$ … $$` se pegan tal cual.

**Orden obligatorio en cada proyecto: primero `00_roles_neon.sql`, luego el script del proyecto.** Los roles no se comparten entre proyectos, por eso `00` va en los seis.

| Proyecto              | 1.º                 | 2.º                                                    |
| --------------------- | ------------------- | ------------------------------------------------------ |
| `empresa-catalogo`    | `00_roles_neon.sql` | `01_catalogo_neon.sql`                                 |
| `empresa-identidad`   | `00_roles_neon.sql` | `02_identidad_neon.sql`                                |
| `empresa-inventarios` | `00_roles_neon.sql` | `03_inventarios_neon.sql`                              |
| `empresa-compras`     | `00_roles_neon.sql` | `04_compras_neon.sql`                                  |
| `empresa-ventas`      | `00_roles_neon.sql` | `05_ventas_neon.sql`                                   |
| `empresa-reportes`    | `00_roles_neon.sql` | ver [§4](#4-base-de-reportes-empresa-reportes-con-fdw) |

Carga los cinco proyectos operativos **antes** que reportes, porque reportes importa sus tablas.

No ejecutes aquí:

- `07_consultas_neon.sql`: son consultas de ejemplo, no instalan nada.
- `08_pruebas_neon.sql`: el bloque A es de solo lectura; los bloques **B, C y D escriben y jamás se ejecutan contra `produccion`** (solo en una rama `test`).
- Los `09_*`: son de la aplicación y se aplican en `dev` ([§5](#5-ramas-dev-y-tablas-de-la-aplicación)).

## 4. Base de reportes (empresa-reportes, con FDW)

`06_reportes_neon.sql` crea servidores `postgres_fdw` que apuntan a los otros cinco proyectos e importa sus tablas en esquemas `fdw_catalogo`, `fdw_identidad`, `fdw_inventarios`, `fdw_compras` y `fdw_ventas`. Encima construye las vistas de reporte.

### 4.1 Preparar una copia local

1. Copia `db/06_reportes_neon.sql` a un archivo **fuera del repositorio** (por ejemplo `C:\Users\<tu-usuario>\neon-local\06_reportes_local.sql`). No edites el original ni subas la copia.
2. Para cada proyecto operativo, en Neon: **Connect** → rama `produccion` → rol `neondb_owner` → activa **Connection pooling**. De esa cadena toma:
   - el **host**, por ejemplo `ep-algo-123456-pooler.us-east-1.aws.neon.tech`;
   - la **contraseña** de `neondb_owner`.
3. En la copia:
   - En cada `CREATE SERVER srv_<x> … OPTIONS (host '…')` cambia **solo el host** por el tuyo.
   - En cada `CREATE USER MAPPING … OPTIONS (user 'neondb_owner', password '<<PASSWORD_X>>')` reemplaza **todo** el marcador, incluidos `<<` y `>>`, por la contraseña, **conservando las comillas simples**:

```sql
-- antes
OPTIONS (user 'neondb_owner', password '<<PASSWORD_CATALOGO>>');
-- después
OPTIONS (user 'neondb_owner', password 'AquiVaLaClaveDeNeon');
```

El usuario ya viene escrito (`neondb_owner`); no hay que añadir `user`/`password` en otro sitio.

### 4.2 Ejecutar

En `empresa-reportes` → SQL Editor → rama `produccion`:

1. Ejecuta `00_roles_neon.sql`.
2. Ejecuta la copia **por partes**: primero las secciones 1 a 4 (extensión, servidores, user mappings, esquemas e `IMPORT FOREIGN SCHEMA`). Si algo falla aquí, el primer error es el que importa (ver [§12](#12-errores-comunes)).
3. Cuando las secciones 1–4 terminen sin error, ejecuta el resto (vistas, sección 5 en adelante).
4. Ejecuta `10_verificacion_reportes_neon.sql` (solo lectura).

### 4.3 Comprobar

```sql
-- Tablas foráneas y vistas creadas
SELECT
  (SELECT count(*) FROM information_schema.foreign_tables) AS tablas_foraneas,
  (SELECT count(*) FROM information_schema.views
     WHERE table_schema NOT IN ('pg_catalog','information_schema')) AS vistas;

-- Debe devolver filas: los datos se leen en vivo desde los otros proyectos
SELECT * FROM vista_reporte_corporativo LIMIT 5;
```

> **¿Por qué reportes "tiene tablas"?** Las del esquema `fdw_*` son **tablas foráneas**: no guardan datos, cada consulta los lee en vivo del proyecto de origen. Lo propio de reportes son las vistas.

> **Ramas `dev` de reportes:** una rama `dev` de `empresa-reportes` hereda los servidores FDW tal cual, o sea que sigue leyendo de `produccion` de los otros cinco proyectos. Es seguro (reportes solo lee) y es lo recomendado para revisar los reportes con los datos del modelo. Si quieres que los reportes muestren lo que creas en las ramas `dev` (pedidos, compras, transferencias de prueba), repúntala: en `empresa-reportes` → SQL Editor → **rama `dev`**, ejecuta una línea por proyecto con el host de su rama `dev` (Connect → rama `dev` → el host que va después de `@`):
>
> ```sql
> ALTER SERVER srv_ventas OPTIONS (SET host 'ep-xxxx-pooler.c-15.us-east-1.aws.neon.tech');
> -- igual para srv_catalogo, srv_identidad, srv_inventarios y srv_compras
> ```
>
> Las ramas heredan las contraseñas, así que los `USER MAPPING` siguen sirviendo. Nunca lo ejecutes con la rama `produccion` seleccionada.

## 5. Ramas `dev` y tablas de la aplicación

La aplicación nunca escribe en `produccion`. En cada proyecto operativo crea una rama:

- Branches → **New branch** → nombre **`dev`**, padre `produccion`, sin fecha de borrado automático (_autodelete: never_).

Luego, en el SQL Editor **con la rama `dev` seleccionada**, ejecuta el script de tablas `app_*` correspondiente (están en la documentación del proyecto, `neon-sql-editor-<x>.sql`; equivalen a `db/09_app_tables.sql` con `-v servicio=<x>` para quien use `psql`):

| Proyecto              | Script en la rama `dev`           |
| --------------------- | --------------------------------- |
| `empresa-catalogo`    | ninguno                           |
| `empresa-identidad`   | `neon-sql-editor-identidad.sql`   |
| `empresa-inventarios` | `neon-sql-editor-inventarios.sql` |
| `empresa-compras`     | `neon-sql-editor-compras.sql`     |
| `empresa-ventas`      | `neon-sql-editor-ventas.sql`      |
| `empresa-reportes`    | ninguno                           |

Estos scripts solo crean tablas nuevas con prefijo `app_` (idempotencia, kardex, refresh tokens, outbox). No tocan las tablas del modelo y se pueden ejecutar dos veces sin problema.

Comprobación (en la rama `dev`):

```sql
SELECT table_name FROM information_schema.tables
WHERE table_name LIKE 'app\_%' ORDER BY 1;
```

Para pruebas con escrituras masivas (bloques B/C/D de `08`) crea además una rama **`test`** y úsala solo para eso. Quien use la CLI tiene el flujo automatizado en [desarrollo.md](./desarrollo.md) (`scripts/branches.sh`).

## 6. Instalar el monorepo

1. Descomprime `plataforma-faseN.zip` (o clona el repositorio) en una carpeta sin espacios raros, por ejemplo `C:\Users\<tu-usuario>\dev\plataforma`.
2. Abre la carpeta en VS Code y, en la terminal:

```powershell
pnpm install
copy .env.example .env
```

Estructura relevante:

```
services/   catalogo, identidad, inventarios, compras, ventas, reportes
gateway/    proxy único /api/<dominio>/* → servicio /v1/*
web/        React + Vite
packages/shared/  auth, errores RFC 7807, idempotencia, utilidades
db/         scripts SQL (00–08, 10 evaluados; 09_* de la aplicación; consultas/ = Q01–Q20 de 07)
docs/       esta guía, arquitectura, decisiones, contrato de datos
```

## 7. Configurar `.env`

Abre `.env` (nunca lo compartas ni lo pegues en chats o issues). Variables necesarias para ejecutar en local:

### 7.1 Secretos de la aplicación

Genera dos valores aleatorios distintos:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

```dotenv
JWT_SECRET=<valor 1>
INTERNAL_SERVICE_TOKEN=<valor 2>
```

### 7.2 Cadenas de conexión

Para cada servicio usa la cadena de la **rama `dev`**, rol `neondb_owner`, **con pooling** (host con `-pooler`):

```dotenv
DATABASE_URL_CATALOGO=postgresql://neondb_owner:<pwd>@ep-xxx-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require
DATABASE_URL_IDENTIDAD=...
DATABASE_URL_INVENTARIOS=...
DATABASE_URL_COMPRAS=...
DATABASE_URL_VENTAS=...
DATABASE_URL_REPORTES=...   # empresa-reportes, rama dev (solo lectura)
```

- Quita `&channel_binding=require` si la consola lo añade al final.
- Comprueba que el host sea el de la rama **`dev`** (en Connect, el selector de rama), no el de `produccion`.
- El comentario de `.env.example` menciona roles `svc_<servicio>`. Esos roles de mínimo privilegio **solo existen si ejecutaste `db/09_service_roles_neon.sql` con `psql`**. Si no, usa `neondb_owner` como arriba. Antes de publicar se recomienda crearlos ([§10](#10-antes-de-publicar)).
- Las variables `AUDITOR_URL_*`, `*_DIRECT`, `NEON_API_KEY` y `SVC_*_PASSWORD` son para las herramientas de CLI; para ejecutar la aplicación pueden quedar vacías.

### 7.3 Navegador, cookies y negocio

```dotenv
CORS_ORIGIN=http://localhost:5173        # gateway
ALLOWED_ORIGINS=http://localhost:5173    # identidad
COOKIE_SECURE=false                      # en local (http); true en producción (https)
REPORT_CUTOFF_DATE=2026-10-31
APP_TIMEZONE=America/Bogota
```

Opcionales (los valores por defecto sirven en local): `CATALOGO_URL`, `IDENTIDAD_URL`, `INVENTARIOS_URL`, `CATALOGO_CACHE_SECONDS=60`, `OUTBOX_INTERVAL_SECONDS=30` (reintento de recepciones de compras y despachos de ventas; `0` lo apaga). `REPORT_CUTOFF_DATE` es la fecha de corte que muestran el tablero y los reportes.

## 8. Arrancar servicios, gateway y web

Opción rápida, todo en una terminal:

```powershell
pnpm dev
```

Opción recomendada para ver los logs por separado: una terminal por proceso, en este orden (cada servicio lee `.env` de la raíz):

```powershell
pnpm --filter @empresa/catalogo dev      # :4001
pnpm --filter @empresa/identidad dev     # :4002
pnpm --filter @empresa/inventarios dev   # :4003 (usa catalogo)
pnpm --filter @empresa/compras dev       # :4004 (usa catalogo, identidad, inventarios)
pnpm --filter @empresa/ventas dev        # :4005 (usa catalogo, identidad, inventarios)
pnpm --filter @empresa/reportes dev      # :4006 (solo su base; lee las demás por FDW)
pnpm --filter @empresa/gateway dev       # :8080
$env:VITE_DEMO_MODE="true"; pnpm --filter @empresa/web dev   # :5173
```

`VITE_DEMO_MODE=true` muestra en la pantalla de login los botones de usuarios de demostración; omítelo para un arranque "limpio". En Linux/macOS: `VITE_DEMO_MODE=true pnpm --filter @empresa/web dev`.

Abre **http://localhost:5173**.

## 9. Verificar la instalación

1. **Salud de cada servicio** (en el navegador o con `curl`):
   - `http://localhost:4001/ready` … `http://localhost:4006/ready` deben responder `200` con `"estado":"lista"`. Si responde `503`, el servicio no llega a su base (revisa la cadena).
   - `http://localhost:8080/api/estado` resume el estado de todos desde el gateway. Reportes sale como `sin-respuesta` hasta la fase 6; es normal.
2. **Documentación de API**: `http://localhost:400X/docs` (Swagger de cada servicio).
3. **Login** con los usuarios de demostración (contraseña `Pass_2026`):

   | Usuario  | Rol              | Qué debería ver                   |
   | -------- | ---------------- | --------------------------------- |
   | `user_1` | ADMIN            | todo                              |
   | `user_2` | GERENCIA         | consultas, sin crear órdenes      |
   | `user_3` | COMPRAS          | órdenes de compra y recepciones   |
   | `user_4` | VENDEDOR (Norte) | catálogo, existencias             |
   | `user_9` | VENDEDOR (Sur)   | igual, sede Sur                   |
   | `user_6` | AUDITOR          | solo lectura                      |
   | `user_7` | INVENTARIO (Sur) | existencias y transferencias, Sur |

4. **Prueba de punta a punta** (en `dev`): con `user_3`, crea una orden de compra y regístrale una recepción; con `user_1`, en Inventario → Existencias, el stock del producto debe subir y el kardex mostrar el movimiento `orden:<id>:recepcion:1`.
5. **Pruebas automáticas**: `pnpm check` ejecuta integridad de scripts, lint, formato, tipos, pruebas, build y búsqueda de secretos. Las pruebas de integración necesitan un Postgres local y las variables `TEST_*` (ver [desarrollo.md](./desarrollo.md)); sin ellas, esas pruebas se omiten.

## 10. Antes de publicar

- **Apaga los logins académicos** `u_*` de `00_roles_neon.sql` en los seis proyectos (sus contraseñas están publicadas): `psql "<cadena directa neondb_owner>" -v estado=OFF -f db/09_demo_logins_toggle.sql`.
- **Inactiva los usuarios de demostración de la aplicación** (`user_1` … `user_21`) desde _Administración → Usuarios_, después de crear tu propio administrador.
- **Crea los roles de servicio** `svc_*` con `db/09_service_roles_neon.sql` y cambia `DATABASE_URL_*` a esos roles.
- `COOKIE_SECURE=true`, `CORS_ORIGIN`/`ALLOWED_ORIGINS` con el dominio real y `VITE_DEMO_MODE=false`.
- Secretos nuevos (`JWT_SECRET`, `INTERNAL_SERVICE_TOKEN`) en el gestor de secretos del hosting, no en archivos.
- Ejecuta `pnpm secrets` y `pnpm check` antes de subir cambios.
- Para publicar en un servidor (AWS EC2 con Docker Compose y Caddy, despliegue automático desde GitHub) sigue [despliegue.md](./despliegue.md).

## 11. Actualizar a una nueva fase

1. Detén los procesos (`Ctrl+C` en cada terminal).
2. Descomprime `cambios-faseN.zip` **sobre** la carpeta del proyecto y acepta reemplazar. Tu `.env` no se toca.
3. Compara `.env.example` con tu `.env` y añade las variables nuevas que indique la fase.
4. Si la fase trae un `neon-sql-editor-<x>.sql`, ejecútalo en la rama **`dev`** de ese proyecto.
5. `pnpm install` y vuelve a arrancar ([§8](#8-arrancar-servicios-gateway-y-web)).

## 12. Errores comunes

| Síntoma                                                                                                                              | Causa probable                                                                                       | Solución                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema "fdw_xxx" does not exist` al crear vistas de reportes                                                                        | Es un error **en cascada**: falló antes un `CREATE SERVER`, `USER MAPPING` o `IMPORT FOREIGN SCHEMA` | Ejecuta solo las secciones 1–4 y lee el **primer** error. Comprueba con `SELECT nspname FROM pg_namespace WHERE nspname LIKE 'fdw_%';` y luego ejecuta el resto |
| `password authentication failed for user "neondb_owner"` en reportes                                                                 | Contraseña mal pegada o con `<<`/`>>`                                                                | Reemplaza el marcador completo y deja las comillas simples                                                                                                      |
| `could not connect to server "srv_x"` / timeout                                                                                      | Host equivocado o de otra región                                                                     | Usa el host `-pooler` de la rama `produccion` del proyecto correcto                                                                                             |
| `role "r_xxx" does not exist`                                                                                                        | Se ejecutó el script del proyecto sin `00_roles_neon.sql`                                            | Ejecuta `00` y luego repite el script del proyecto                                                                                                              |
| `relation "app_xxx" does not exist` en un servicio                                                                                   | Falta el script de tablas `app_*` en la rama `dev`                                                   | [§5](#5-ramas-dev-y-tablas-de-la-aplicación)                                                                                                                    |
| `password authentication failed for user "svc_xxx"`                                                                                  | El `.env` usa un rol `svc_*` que no se creó                                                          | Usa `neondb_owner` de la rama `dev` ([§7.2](#72-cadenas-de-conexión))                                                                                           |
| El servicio arranca pero `/ready` da 503                                                                                             | Cadena de conexión inválida o rama suspendida                                                        | Revisa la cadena; abre la rama en Neon para despertarla                                                                                                         |
| Cambié el `.env` y el servicio sigue usando lo anterior (p. ej. `relation "app_..." does not exist` aunque la tabla existe en `dev`) | El modo `dev` recarga al cambiar código, **no** al cambiar `.env`                                    | Detén el servicio (`Ctrl+C`) y vuelve a arrancarlo                                                                                                              |
| `EADDRINUSE :::4001`                                                                                                                 | Un proceso anterior sigue vivo                                                                       | Cierra la terminal anterior o `npx kill-port 4001`                                                                                                              |
| `EPERM` con `corepack enable`                                                                                                        | Permisos de Windows                                                                                  | Instala pnpm con `npm install -g pnpm@10.28.0`                                                                                                                  |
| Login funciona pero al recargar se pierde la sesión                                                                                  | Cookie `Secure` en http (por defecto es `true`)                                                      | `COOKIE_SECURE=false` en local                                                                                                                                  |
| Error de CORS en el navegador                                                                                                        | Origen no permitido                                                                                  | `CORS_ORIGIN` y `ALLOWED_ORIGINS` = `http://localhost:5173`                                                                                                     |
| `pnpm db:integrity` falla                                                                                                            | Se editó un script evaluado (`00`–`08`, `10`)                                                        | Restaura el original; trabaja sobre copias locales                                                                                                              |
| Compras: recepción queda "pendiente de confirmar"                                                                                    | Inventarios no respondió                                                                             | Es esperado: el reintento automático la confirma sin duplicar stock cuando inventarios vuelve                                                                   |

Más contexto técnico: [arquitectura.md](./arquitectura.md), [decisiones.md](./decisiones.md), [desarrollo.md](./desarrollo.md), [db/README_NEON.md](../db/README_NEON.md).
