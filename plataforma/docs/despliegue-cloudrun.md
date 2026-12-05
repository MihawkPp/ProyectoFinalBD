# Alternativa: despliegue en Google Cloud Run

> El despliegue principal es en una VM de AWS EC2 ([despliegue.md](despliegue.md)). Esta guía queda lista por si se prefiere no mantener un servidor: el código ya soporta Cloud Run y el CI despliega allí si existen las variables `GCP_*`.

Resultado: los 8 contenedores corren en Cloud Run, cada uno como un servicio que se enciende con las peticiones y se apaga cuando nadie lo usa. Las bases siguen en Neon (rama `produccion`). Con el tráfico de una aplicación académica, el uso cabe en el nivel gratuito de Google Cloud.

**Cada push a `main` se despliega solo**: GitHub Actions corre todas las verificaciones y, si pasan, construye las imágenes, las sube a Artifact Registry y actualiza Cloud Run.

```
Navegador ─HTTPS─▶ web (Caddy, pública) ─X-Edge-Secret─▶ gateway (pública, solo acepta a Caddy)
                                                          │ token IAM de Google
                                                          ▼
                         catalogo · identidad · inventarios · compras · ventas · reportes (privados)
                                                          │ TLS
                                                          ▼
                                             Neon (6 proyectos, rama produccion)

git push main ─▶ CI: gitleaks · calidad · Playwright · imágenes ─▶ Workload Identity ─▶ deploy/cloudrun/desplegar.sh
```

La guía principal, con una máquina virtual, está en [despliegue.md](despliegue.md).

## Cómo queda protegido

| Capa            | Qué hace                                                                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTPS           | Lo pone Google en la URL `https://web-….run.app` (o tu dominio). Caddy ya no pide certificados                                                                                                                                         |
| web (Caddy)     | Única entrada para el navegador. Sirve la web y reenvía `/api` al gateway con `X-Edge-Secret` y una sola IP de cliente ya resuelta                                                                                                     |
| gateway         | Tiene URL pública, pero con `EDGE_SECRET` responde 404 a todo lo que no venga de Caddy. Así nadie salta la auditoría ni el rate-limit, ni falsifica la IP que usa el bloqueo de login                                                  |
| Seis servicios  | **Privados**: Cloud Run rechaza cualquier petición sin un token de identidad de Google. Se llaman entre sí con `X-Serverless-Authorization` (ver `packages/shared/src/cloud-run.ts`) y además siguen exigiendo JWT y `x-service-token` |
| Secretos        | En Secret Manager. Cloud Run los inyecta como variables de entorno; no pasan por GitHub ni por los logs                                                                                                                                |
| GitHub → Google | Sin llaves guardadas: Workload Identity Federation. Solo la rama `main` de este repositorio puede desplegar                                                                                                                            |

## Diferencias con correr en un servidor

- **Arranque en frío.** Tras unos 15 minutos sin uso, los contenedores se apagan. La primera carga después de eso despierta varios servicios y las bases de Neon, y puede tardar **5–15 segundos**; luego va normal. Antes de una demostración, abre la página un par de minutos antes.
- **Reintentos de sagas.** En Cloud Run no hay CPU entre peticiones para el temporizador interno (`OUTBOX_INTERVAL_SECONDS=0`). Lo reemplaza Cloud Scheduler, que llama cada 30 minutos a `/internal/outbox/procesar` de compras y ventas (§5). El botón "Reintentar" de la interfaz sigue funcionando.
- **Estado en memoria.** identidad corre con una sola instancia para que el bloqueo por intentos fallidos sea consistente; se reinicia cuando el servicio se apaga.

## 0. Antes de empezar (obligatorio)

Todo esto se hace en la rama **`produccion`** de cada proyecto Neon, que es la que usará el despliegue. Tu equipo sigue trabajando contra `dev` con su propio `.env`.

1. **Tablas de la aplicación.** En el SQL Editor de Neon, rama `produccion`, rol `neondb_owner`, pega y ejecuta el script de cada proyecto (solo crean tablas `app_*` y se pueden repetir sin problema):

   | Proyecto              | Script                                        |
   | --------------------- | --------------------------------------------- |
   | `empresa-identidad`   | `db/sql-editor/09_app_tables_identidad.sql`   |
   | `empresa-inventarios` | `db/sql-editor/09_app_tables_inventarios.sql` |
   | `empresa-compras`     | `db/sql-editor/09_app_tables_compras.sql`     |
   | `empresa-ventas`      | `db/sql-editor/09_app_tables_ventas.sql`      |

   Sin estas tablas el login falla (no hay dónde guardar el refresh token) y las sagas no funcionan.

2. **Logins de demostración apagados.** Hay dos tipos y ambos tienen contraseñas públicas:
   - Los logins de base de datos `u_*` de `00_roles_neon.sql`: apágalos con `psql "<cadena directa de neondb_owner>" -v estado=OFF -f db/09_demo_logins_toggle.sql` en cada proyecto (Cloud Shell trae `psql`).
   - Los usuarios de la aplicación (`user_1` … `user_21`): después del primer despliegue (§5), crea tu administrador real en _Administración → Usuarios_, entra con él e **inactiva** los de demostración. Su contraseña está en el repositorio público.

3. **Roles de mínimo privilegio (recomendado).** Ejecuta `db/09_service_roles_neon.sql` con `psql` en cada proyecto (ver [instalación §10](instalacion.md#10-antes-de-publicar)) y usa cadenas con `svc_<servicio>` en el paso §2 en lugar de `neondb_owner`.

4. **Las pruebas con escrituras** (bloques B/C/D de `08`, Playwright con `E2E_ESCRITURAS=1`) **nunca** se ejecutan contra `produccion`.

## 1. Crear el proyecto de Google Cloud

1. Entra a [console.cloud.google.com](https://console.cloud.google.com) con tu cuenta de Google.
2. Arriba, en el selector de proyectos → **Proyecto nuevo** → nombre `plataforma-bd` (o el que quieras) → **Crear**. Anota el **ID del proyecto** que aparece debajo del nombre.
3. **Facturación**: ☰ → **Facturación** → vincula una cuenta de facturación al proyecto (pide tarjeta; Google no cobra mientras el uso quede en el nivel gratuito).
4. **Alerta de costo**: ☰ → **Facturación → Presupuestos y alertas → Crear presupuesto** → monto **1 USD** → alertas al 50 %, 90 % y 100 %. Así te avisa por correo antes de cualquier cobro real.

Costo esperado: Cloud Run, Cloud Scheduler (2 de las 3 tareas gratuitas) y Artifact Registry (se conservan solo 3 versiones por imagen) quedan en el nivel gratuito con poco tráfico. Secret Manager cobra unos centavos al mes por los 9 secretos (incluye 6 gratis). Revisa las condiciones vigentes del nivel gratuito en la documentación de Google Cloud.

## 2. Preparar el proyecto (una sola vez, en Cloud Shell)

Abre **Cloud Shell** (el ícono `>_` arriba a la derecha de la consola). Ya trae `gcloud` con tu sesión, `git` y `psql`. Ahí:

```bash
gcloud config set project <ID-del-proyecto>
git clone https://github.com/MihawkPp/ProyectoFinalBD.git
bash ProyectoFinalBD/plataforma/deploy/cloudrun/preparar.sh
```

El script (`deploy/cloudrun/preparar.sh`) es idempotente y hace todo lo de Google Cloud:

- Comprueba la facturación y activa las APIs (Cloud Run, Artifact Registry, Secret Manager, IAM, Cloud Scheduler).
- Crea el registro de imágenes `plataforma` en `us-east4` (Virginia, junto a Neon) con limpieza automática.
- Crea dos cuentas de servicio: `plataforma-run` (la usan los contenedores) y `plataforma-deploy` (la usa GitHub).
- **Te pide las 6 cadenas de Neon** de la rama `produccion` (pooled, con `sslmode=require`, sin `&channel_binding=require`). Se escriben a ciegas: no se ven en pantalla ni quedan en el historial. Se copian de Neon → proyecto → **Connect** → rama `produccion`.
- Genera `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` y `EDGE_SECRET` aleatorios (nadie necesita verlos).
- Pide (opcional, a ciegas) `GOOGLE_API_KEY` (clave de Gemini de Google AI Studio) para el asistente de IA. Si la omites, el asistente se despliega desactivado (503). Si el proyecto ya estaba preparado, vuelve a ejecutar el script para crearla y para dar a `plataforma-deploy` el rol `secretmanager.viewer` (solo metadatos), con el que el CI comprueba si existe.
- Configura Workload Identity Federation para que solo la rama `main` de `MihawkPp/ProyectoFinalBD` pueda desplegar.

Al final imprime cinco valores. Si más adelante necesitas cambiar una cadena de Neon, vuelve a ejecutarlo con `REEMPLAZAR=1 bash …/preparar.sh`.

## 3. Variables en GitHub

En el repositorio: **Settings → Secrets and variables → Actions → pestaña _Variables_ → New repository variable**. Crea las cinco que imprimió el script (no son secretos: no dan acceso por sí solas):

| Variable             | Ejemplo                                                                                |
| -------------------- | -------------------------------------------------------------------------------------- |
| `GCP_PROJECT_ID`     | `plataforma-bd`                                                                        |
| `GCP_PROJECT_NUMBER` | `123456789012`                                                                         |
| `GCP_REGION`         | `us-east4`                                                                             |
| `GCP_WIF_PROVIDER`   | `projects/123456789012/locations/global/workloadIdentityPools/github/providers/github` |
| `GCP_DEPLOY_SA`      | `plataforma-deploy@plataforma-bd.iam.gserviceaccount.com`                              |

Opcional: `PUBLIC_ORIGIN` = `https://app.midominio.com` si mapeas un dominio propio a la web (§7).

Mientras `GCP_PROJECT_ID` no exista, el trabajo de despliegue se omite y el CI sigue en verde.

## 4. Primer despliegue

Haz un push a `main` (o, en la pestaña **Actions**, vuelve a ejecutar el último run). El trabajo **Desplegar en Cloud Run** (`deploy/cloudrun/desplegar.sh`):

1. Construye las 9 imágenes y las sube a Artifact Registry con la etiqueta del commit.
2. Despliega los seis servicios y el asistente como **privados** (el asistente, con una sola instancia y sin cadenas de Neon ni `INTERNAL_SERVICE_TOKEN`), luego el gateway y la web como públicos.
3. Espera a que `https://web-<número>.us-east4.run.app/api/estado` muestre los seis servicios y el asistente en `"lista"` (hasta ~3 minutos la primera vez).

La URL de la aplicación sale al final del log del trabajo y en la consola: ☰ → **Cloud Run** → servicio `web`.

## 5. Después del primer despliegue

1. **Reintentos de sagas**: en Cloud Shell, `bash ProyectoFinalBD/plataforma/deploy/cloudrun/preparar.sh programador`. Crea dos tareas de Cloud Scheduler (`outbox-compras`, `outbox-ventas`) que corren cada 30 minutos con un token de identidad de la cuenta `plataforma-run`. El token interno queda guardado en la configuración de esas tareas, visible solo para los dueños del proyecto.
2. **Termina §0.2**: crea tu administrador real e inactiva `user_1` … `user_21`.
3. Abre la URL de `web` y comprueba que inicias sesión, que el tablero carga y que un despacho de prueba descuenta inventario.

## 6. Operación

| Tarea                               | Cómo                                                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Publicar un cambio                  | Push a `main`                                                                                                                        |
| Cambio de base de datos (`db/09_*`) | Ejecútalo **antes** del push, primero en `dev` y luego en `produccion`. El despliegue no ejecuta SQL                                 |
| Cambiar una cadena de Neon          | `REEMPLAZAR=1 bash …/preparar.sh` y luego vuelve a ejecutar el último despliegue en _Actions_ (Cloud Run lee `:latest` al desplegar) |
| Ver logs                            | Consola → **Cloud Run** → servicio → **Registros** (JSON, sin cadenas de conexión)                                                   |
| Estado                              | `curl -s https://web-<número>.us-east4.run.app/api/estado`                                                                           |
| Volver a una versión anterior       | Consola → Cloud Run → servicio → **Revisiones** → enviar el tráfico a la anterior; o `git revert` y push                             |
| Pausar todo                         | No hace falta: sin tráfico no hay instancias ni cobro de CPU                                                                         |
| Copias de seguridad                 | Neon: historial y ramas (punto en el tiempo). Cloud Run no guarda datos de negocio                                                   |

## 7. Dominio propio (opcional)

Con la URL `https://web-….run.app` basta. Si tienes un dominio: consola → **Cloud Run → Administrar dominios personalizados** → asigna el dominio al servicio `web` y crea en tu proveedor los registros DNS que indique. Luego crea la variable `PUBLIC_ORIGIN` en GitHub (§3) y vuelve a desplegar, para que CORS y las cookies acepten ese origen.

## 8. Lista de verificación final

- [ ] Tablas `app_*` creadas en `produccion` de identidad, inventarios, compras y ventas.
- [ ] Logins `u_*` apagados y usuarios `user_1` … `user_21` inactivos; existe un administrador real.
- [ ] Presupuesto con alertas creado en Facturación.
- [ ] Cadenas de Neon en Secret Manager apuntan a `produccion`, con `sslmode=require` (y `svc_<servicio>` si se crearon).
- [ ] Los seis servicios de datos aparecen en Cloud Run con **Autenticación requerida**; solo `web` y `gateway` permiten acceso público.
- [ ] `https://gateway-<número>.us-east4.run.app/api/estado` llamado directamente responde 404 (solo acepta a Caddy).
- [ ] `/api/estado` desde la web muestra todo `"lista"`.
- [ ] Tareas `outbox-compras` y `outbox-ventas` en Cloud Scheduler.
- [ ] El último push a `main` terminó con _Desplegar en Cloud Run_ en verde.
