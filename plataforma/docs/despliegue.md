# Despliegue en AWS EC2 con Docker Compose y Caddy

Resultado: una instancia EC2 con 9 contenedores (6 servicios, asistente de IA, gateway y Caddy). Caddy es lo único expuesto a internet: sirve la web, obtiene el certificado HTTPS automáticamente y reenvía `/api` al gateway. Las bases siguen en Neon (rama `produccion`).

Después de la primera instalación, **cada push a `main` se despliega solo**: GitHub Actions corre todas las verificaciones y, si pasan, entra por SSH al servidor y ejecuta `deploy/desplegar.sh`.

Alternativa sin servidor (Google Cloud Run): [despliegue-cloudrun.md](despliegue-cloudrun.md).

```
Internet ──443──▶ Caddy (web + TLS) ──▶ gateway:8080 ──▶ catalogo:4001 … reportes:4006 ──TLS──▶ Neon (6 proyectos, rama produccion)

git push main ──▶ CI: gitleaks · calidad · Playwright · imágenes ──▶ SSH ──▶ deploy/desplegar.sh ──▶ docker compose up -d
```

Nada de la aplicación depende de AWS: los mismos pasos sirven para cualquier servidor Ubuntu con Docker (cambian §1 y §2). No se usa RDS: las bases siguen en Neon.

## 0. Antes de empezar (obligatorio)

Todo esto se hace en la rama **`produccion`** de cada proyecto Neon, que es la que usará el servidor. Tu equipo sigue trabajando contra `dev` con su propio `.env`.

1. **Tablas de la aplicación.** En el SQL Editor de Neon, rama `produccion`, rol `neondb_owner`, pega y ejecuta el script de cada proyecto (solo crean tablas `app_*`, se pueden repetir sin problema):

   | Proyecto              | Script                                        |
   | --------------------- | --------------------------------------------- |
   | `empresa-identidad`   | `db/sql-editor/09_app_tables_identidad.sql`   |
   | `empresa-inventarios` | `db/sql-editor/09_app_tables_inventarios.sql` |
   | `empresa-compras`     | `db/sql-editor/09_app_tables_compras.sql`     |
   | `empresa-ventas`      | `db/sql-editor/09_app_tables_ventas.sql`      |

   Sin estas tablas el login falla (no hay dónde guardar el refresh token) y las sagas no funcionan.

2. **Logins de demostración apagados.** Hay dos tipos y ambos tienen contraseñas públicas:
   - Los logins de base de datos `u_*` de `00_roles_neon.sql`: apágalos con `psql "<cadena directa de neondb_owner>" -v estado=OFF -f db/09_demo_logins_toggle.sql` en cada proyecto (desde el servidor, ver §4, o desde tu equipo).
   - Los usuarios de la aplicación sembrados (`user_1` … `user_21`): después del primer arranque (§6), crea tu usuario administrador real en _Administración → Usuarios_, entra con él e **inactiva** los de demostración. Su contraseña está en el repositorio público.
3. **Roles de mínimo privilegio (recomendado).** Ejecuta `db/09_service_roles_neon.sql` con `psql` en cada proyecto (ver [instalación §10](instalacion.md#10-antes-de-publicar)) y usa `svc_<servicio>` en las `DATABASE_URL_*` del servidor en lugar de `neondb_owner`.
4. **Las pruebas con escrituras** (bloques B/C/D de `08`, Playwright con `E2E_ESCRITURAS=1`) **nunca** se ejecutan contra `produccion`.

## 1. Crear la instancia EC2

En la consola de AWS, con la región **`us-east-1` (N. Virginia)** seleccionada arriba a la derecha (la misma de Neon: menos latencia), ve a **EC2 → Instances → Launch instances**. Las cuentas nuevas del plan gratuito pueden quedar limitadas a **`us-east-2` (Ohio)**: también sirve, porque está muy cerca de Virginia. No hace falta activar las funciones avanzadas para cambiar de región.

| Opción         | Valor                                                                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name           | `plataforma`                                                                                                                                                                                          |
| AMI            | **Ubuntu Server 24.04 LTS**, arquitectura **64-bit (x86)** (o **64-bit (Arm)** si eliges un tipo `t4g`)                                                                                               |
| Instance type  | Uno marcado **Free tier eligible** con **al menos 2 GB**: `t3.small` (x86) o `t4g.small` (Arm). Si aparece `c7i-flex.large` o `m7i-flex.large` como elegible, es mejor (4–8 GB, construye más rápido) |
| Key pair       | **Create new key pair** → tipo `ED25519`, formato `.pem` → se descarga; guárdalo fuera del repositorio (p. ej. `C:\Users\<tú>\.ssh\aws-plataforma.pem`)                                               |
| Network        | VPC por defecto, **Auto-assign public IP: Enable**                                                                                                                                                    |
| Security group | **Create security group** con tres reglas de entrada (ver §2)                                                                                                                                         |
| Storage        | **30 GB gp3** (el nivel gratuito incluye hasta 30 GB)                                                                                                                                                 |

- **Costo**: las cuentas nuevas tienen un plan gratuito con créditos por tiempo limitado, y la IP pública se cobra por hora (se descuenta de los créditos). Crea una alerta en **Billing → Budgets → Create budget → Zero spend budget** para que AWS te avise antes de cualquier cobro. Revisa las condiciones vigentes de tu cuenta.
- **No hace falta RDS**: las bases siguen en Neon. EC2 solo corre los contenedores.
- **IP fija (recomendado)**: la IP pública cambia si la instancia se detiene. En **EC2 → Elastic IPs → Allocate Elastic IP address** reserva una y luego **Actions → Associate Elastic IP address** con la instancia. Usa esa IP en el dominio (§3).

## 2. Abrir los puertos (security group)

Reglas de entrada del security group de la instancia (_Instance → Security → Security groups → Edit inbound rules_):

| Tipo  | Puerto | Origen      |
| ----- | ------ | ----------- |
| SSH   | 22     | `0.0.0.0/0` |
| HTTP  | 80     | `0.0.0.0/0` |
| HTTPS | 443    | `0.0.0.0/0` |

El 22 queda abierto a cualquier origen porque GitHub Actions entra desde IPs que cambian. El acceso es solo con llave (la imagen de Ubuntu no acepta contraseñas) y la llave del CI solo puede ejecutar el despliegue (§7). Nada más: el gateway y los servicios no se publican. En AWS no hay que tocar iptables.

## 3. Dominio

Caddy necesita un nombre de dominio para pedir el certificado HTTPS.

- **Con dominio propio**: crea un registro `A` (p. ej. `app.midominio.com`) apuntando a la Elastic IP.
- **Gratis con DuckDNS**: entra a [duckdns.org](https://www.duckdns.org), inicia sesión con GitHub o Google, crea un subdominio (p. ej. `plataforma-bd.duckdns.org`) y escribe la Elastic IP en _current ip_ → **update ip**.

Comprueba desde tu equipo que el nombre ya resuelve a la IP: `nslookup plataforma-bd.duckdns.org`.

## 4. Preparar el servidor

Desde PowerShell en tu equipo (Windows trae `ssh`). El primer comando deja la llave legible solo por ti; sin eso `ssh` la rechaza:

```powershell
icacls "$env:USERPROFILE\.ssh\aws-plataforma.pem" /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i "$env:USERPROFILE\.ssh\aws-plataforma.pem" ubuntu@<ip-elastica>
```

Ya dentro del servidor:

```bash
# Sistema al día y actualizaciones de seguridad automáticas
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y unattended-upgrades git postgresql-client
sudo dpkg-reconfigure -plow unattended-upgrades

# Memoria de intercambio: con 2 GB, construir las 8 imágenes a la vez puede quedarse sin memoria
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

exit   # sal y vuelve a entrar para que el grupo docker tenga efecto
```

## 5. Clonar el repositorio y crear el `.env` del servidor

```bash
git clone https://github.com/MihawkPp/ProyectoFinalBD.git ~/ProyectoFinalBD
cd ~/ProyectoFinalBD/plataforma
cp .env.example .env && chmod 600 .env
openssl rand -base64 48   # ejecútalo dos veces: un valor para JWT_SECRET y otro para INTERNAL_SERVICE_TOKEN
nano .env
```

Este `.env` vive **solo en el servidor**: no está en el repositorio, el despliegue automático no lo toca y nunca se copia a una imagen. Valores:

| Variable                               | Valor                                                                                                                                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL_*` (6)                   | Cadenas **pooled** de la rama **`produccion`** de cada proyecto, con `sslmode=require` y sin `&channel_binding=require`. Rol `svc_<servicio>` si los creaste (§0.3). En producción el servicio no arranca sin `sslmode=require`          |
| `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` | Los dos valores de `openssl rand`, distintos entre sí y distintos a los de tu equipo                                                                                                                                                     |
| `CORS_ORIGIN`, `ALLOWED_ORIGINS`       | `https://plataforma-bd.duckdns.org` (tu dominio exacto, con `https://`)                                                                                                                                                                  |
| `COOKIE_SECURE`                        | `true`                                                                                                                                                                                                                                   |
| `SITE_ADDRESS`                         | `plataforma-bd.duckdns.org` (sin `https://`; Caddy pide el certificado para este nombre)                                                                                                                                                 |
| `REPORT_CUTOFF_DATE`                   | `2026-10-31`                                                                                                                                                                                                                             |
| `APP_TIMEZONE`                         | `America/Bogota`                                                                                                                                                                                                                         |
| `VITE_DEMO_MODE`                       | `false`                                                                                                                                                                                                                                  |
| `ANTHROPIC_API_KEY` (opcional)         | Clave de Anthropic para el asistente de IA. Sin ella el asistente arranca y el chat responde «no disponible». Docker Compose solo le pasa al asistente sus propias variables (no recibe las cadenas de Neon ni `INTERNAL_SERVICE_TOKEN`) |

Las cadenas se copian de Neon → proyecto → **Connect** → rama `produccion` → _Pooled connection_. Escríbelas directamente en el `nano` del servidor; no las pegues en chats ni issues.

## 6. Primer arranque

```bash
cd ~/ProyectoFinalBD/plataforma
./deploy/desplegar.sh
```

El script actualiza el código, construye las 8 imágenes en el servidor (la primera vez tarda varios minutos), levanta los contenedores y espera a que todos queden sanos. Luego:

```bash
docker compose ps                                       # todos "healthy"; web "running"
curl -s https://plataforma-bd.duckdns.org/api/estado     # los seis servicios en "lista"
```

Abre `https://plataforma-bd.duckdns.org` en el navegador: debe cargar con candado. La primera petición puede tardar unos segundos si Neon estaba suspendido. Si el certificado falla, revisa §2 y §3 y mira `docker compose logs web`.

Ahora termina §0.2: crea tu administrador real e inactiva `user_1` … `user_21`.

## 7. Despliegue automático desde GitHub

El trabajo **Desplegar en la VM (EC2)** de `.github/workflows/ci.yml` corre solo en push a `main`, solo si pasaron gitleaks, calidad, Playwright e imágenes, y solo si existe la variable `DEPLOY_HOST`. Mientras no la crees, se omite.

**a) Llave exclusiva para el CI.** En PowerShell, en tu equipo:

```powershell
ssh-keygen -t ed25519 -N '""' -C "github-despliegue" -f "$env:USERPROFILE\.ssh\github-despliegue"
Get-Content "$env:USERPROFILE\.ssh\github-despliegue.pub"
```

**b) Autorizarla en el servidor solo para desplegar.** En el servidor, agrega una línea al final de `~/.ssh/authorized_keys` (con `nano ~/.ssh/authorized_keys`), pegando la llave pública después del prefijo:

```
command="/home/ubuntu/ProyectoFinalBD/plataforma/deploy/desplegar.sh",restrict ssh-ed25519 AAAA…(tu llave pública)… github-despliegue
```

`command=` hace que esa llave **solo** pueda ejecutar el script de despliegue (sin consola, sin túneles), aunque alguien la robara. Tu llave personal de AWS (la primera línea del archivo) sigue funcionando normal. No borres esa primera línea.

**c) Huella del servidor.** En el servidor, cambiando el nombre por tu dominio (el mismo valor que pondrás en `DEPLOY_HOST`):

```bash
echo "plataforma-bd.duckdns.org $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
```

**d) GitHub.** En el repositorio: **Settings → Secrets and variables → Actions**:

| Dónde                 | Nombre               | Valor                                                                                                                             |
| --------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Pestaña **Variables** | `DEPLOY_HOST`        | `plataforma-bd.duckdns.org` (o la Elastic IP)                                                                                     |
| Pestaña **Secrets**   | `DEPLOY_SSH_KEY`     | El contenido completo de `github-despliegue` (la llave **privada**, sin `.pub`), incluidas las líneas `-----BEGIN…` y `-----END…` |
| Pestaña **Secrets**   | `DEPLOY_KNOWN_HOSTS` | La línea que imprimió el paso c                                                                                                   |

Luego puedes borrar la llave privada de tu equipo (`github-despliegue`): ya solo la necesita GitHub. Si la pierdes, generas otra y repites a–d.

**e) Probar.** Haz cualquier cambio, commit y push a `main`. En la pestaña **Actions** el trabajo _Desplegar en la VM (EC2)_ muestra la salida de `desplegar.sh`. Si un servicio no arranca, queda en rojo con los últimos logs y el resto de contenedores sigue con lo que ya corría.

## 8. Operación

| Tarea                                    | Cómo                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Publicar un cambio                       | Push a `main` (automático, §7). A mano en el servidor: `~/ProyectoFinalBD/plataforma/deploy/desplegar.sh`            |
| Cambio de base de datos (`db/09_*`)      | Ejecútalo **antes** del push, primero en `dev` y luego en `produccion`. El despliegue no ejecuta SQL                 |
| Cambiar el `.env` del servidor           | `nano .env` y luego `docker compose up -d --force-recreate` (los contenedores no releen `.env` solos)                |
| Ver logs (JSON, sin cadenas de conexión) | `docker compose logs -f --tail=100 gateway`                                                                          |
| Estado                                   | `docker compose ps` y `curl -s https://<dominio>/api/estado`                                                         |
| Uso de memoria                           | `docker stats --no-stream`                                                                                           |
| Volver a una versión anterior            | Haz `git revert` del commit problemático y push: se despliega la versión corregida                                   |
| Copias de seguridad                      | Neon: historial y ramas (punto en el tiempo). El servidor no guarda datos de negocio, solo los certificados de Caddy |

Monitoreo sugerido: un chequeo externo gratuito (UptimeRobot) a `https://<dominio>/api/estado` cada 5 minutos.

## 9. Construir detrás de un proxy corporativo

Si la red inspecciona TLS y `pnpm install` falla con `SELF_SIGNED_CERT_IN_CHAIN`, pasa el certificado como **secreto de build** (no queda en la imagen):

```bash
docker build --secret id=ca,src=/ruta/ca-corporativa.crt --build-arg APP=services/catalogo --build-arg PORT=4001 -t plataforma/catalogo .
```

## 10. Lista de verificación final

- [ ] Tablas `app_*` creadas en `produccion` de identidad, inventarios, compras y ventas.
- [ ] Logins `u_*` apagados y usuarios `user_1` … `user_21` inactivos; existe un administrador real.
- [ ] `DATABASE_URL_*` del servidor apuntan a `produccion`, con `sslmode=require` (y `svc_<servicio>` si se crearon).
- [ ] `COOKIE_SECURE=true`, `VITE_DEMO_MODE=false`, `CORS_ORIGIN`/`ALLOWED_ORIGINS` con el dominio exacto.
- [ ] Security group: solo 22, 80 y 443.
- [ ] `https://` carga con candado; `http://` redirige.
- [ ] `/docs` de los servicios no es accesible (no se publican; además `NODE_ENV=production` los apaga).
- [ ] `docker compose ps` todo sano; `/api/estado` todo `"lista"`.
- [ ] El `.env` del servidor tiene permisos `600` y no está en el repositorio.
- [ ] Variable `DEPLOY_HOST` y secretos `DEPLOY_*` creados; la llave del CI tiene `command=` y `restrict` en `authorized_keys`.
- [ ] Un push de prueba a `main` terminó con el trabajo _Desplegar en la VM (EC2)_ en verde.
