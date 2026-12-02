# Despliegue en Oracle Cloud (Always Free) con Docker Compose y Caddy

Resultado: una máquina virtual gratuita de Oracle Cloud con 8 contenedores (6 servicios, gateway y Caddy). Caddy es lo único expuesto a internet: sirve la web, obtiene el certificado HTTPS automáticamente y reenvía `/api` al gateway. Las bases siguen en Neon (rama `produccion`).

Después de la primera instalación, **cada push a `main` se despliega solo**: GitHub Actions corre todas las verificaciones y, si pasan, entra por SSH al servidor y ejecuta `deploy/desplegar.sh`.

```
Internet ──443──▶ Caddy (web + TLS) ──▶ gateway:8080 ──▶ catalogo:4001 … reportes:4006 ──TLS──▶ Neon (6 proyectos, rama produccion)

git push main ──▶ CI: gitleaks · calidad · Playwright · imágenes ──▶ SSH ──▶ deploy/desplegar.sh ──▶ docker compose up -d
```

Nada de la aplicación depende de Oracle: los mismos pasos sirven para cualquier servidor Ubuntu con Docker (cambian §1 y §2).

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

## 1. Crear la máquina virtual

En la consola de Oracle Cloud: **☰ → Compute → Instances → Create instance**.

| Opción      | Valor                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Name        | `plataforma`                                                                                                                                    |
| Image       | **Canonical Ubuntu 24.04** (al elegir la forma Ampere se usa la variante `aarch64`)                                                             |
| Shape       | **Ampere → `VM.Standard.A1.Flex`**, 2 OCPU y 12 GB (el nivel gratuito permite hasta 4 OCPU y 24 GB en total). Debe decir _Always Free-eligible_ |
| Networking  | Crear una VCN nueva con **subred pública** y marcar **Assign a public IPv4 address**                                                            |
| SSH keys    | **Generate a key pair for me** → descarga la llave privada y guárdala fuera del repositorio (p. ej. `C:\Users\<tú>\.ssh\oracle-plataforma.key`) |
| Boot volume | El tamaño por defecto (~47 GB) basta; el nivel gratuito incluye hasta 200 GB                                                                    |

- **"Out of capacity"**: es frecuente con Ampere. Prueba otro _availability domain_, una forma más pequeña (1 OCPU, 6 GB también alcanza) o vuelve a intentar más tarde.
- **Región**: la región de inicio de la cuenta no se puede cambiar. Las bases de Neon están en `us-east-1` (Virginia); si tu región está lejos, cada página tardará algo más porque cada petición consulta Neon varias veces. `US East (Ashburn)` es la más cercana.
- **IP fija (recomendado)**: la IP pública por defecto cambia si la instancia se recrea. En **Networking → IP management → Reserved public IPs** reserva una y asígnala a la instancia (_Instance → Attached VNICs → IPv4 Addresses → Edit_). Es gratuita mientras esté asignada.
- **Instancias inactivas**: Oracle puede reclamar instancias Always Free con uso muy bajo durante días. Si te pasa, pasar la cuenta a _Pay As You Go_ lo evita y sigue sin costo dentro de los límites gratuitos (revisa las condiciones vigentes en la documentación de Oracle).

## 2. Abrir los puertos 80 y 443

En Oracle hay **dos** cortafuegos y hay que abrir ambos.

**a) Lista de seguridad de la subred.** _Instance → Subnet → Security Lists → Default Security List → Add Ingress Rules_:

| Source CIDR | Protocolo | Puerto destino |
| ----------- | --------- | -------------- |
| `0.0.0.0/0` | TCP       | `80`           |
| `0.0.0.0/0` | TCP       | `443`          |

La regla del puerto 22 ya viene creada. Debe quedar abierta a `0.0.0.0/0` porque GitHub Actions entra desde IPs que cambian; el acceso es solo con llave (la imagen de Ubuntu de Oracle no acepta contraseñas) y la llave del CI solo puede ejecutar el despliegue (§7).

**b) iptables dentro de Ubuntu.** La imagen de Oracle trae reglas que bloquean todo menos el 22. Se abre en §4.

## 3. Dominio

Caddy necesita un nombre de dominio para pedir el certificado HTTPS.

- **Con dominio propio**: crea un registro `A` (p. ej. `app.midominio.com`) apuntando a la IP pública.
- **Gratis con DuckDNS**: entra a [duckdns.org](https://www.duckdns.org), crea un subdominio (p. ej. `plataforma-bd.duckdns.org`) y escribe la IP pública de la instancia en _current ip_.

Comprueba desde tu equipo que el nombre ya resuelve a la IP: `nslookup plataforma-bd.duckdns.org`.

## 4. Preparar el servidor

Desde PowerShell en tu equipo (Windows trae `ssh`):

```powershell
icacls "$env:USERPROFILE\.ssh\oracle-plataforma.key" /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i "$env:USERPROFILE\.ssh\oracle-plataforma.key" ubuntu@<ip-publica>
```

Ya dentro del servidor:

```bash
# Sistema al día y actualizaciones de seguridad automáticas
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y unattended-upgrades git postgresql-client
sudo dpkg-reconfigure -plow unattended-upgrades

# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# Abrir 80 y 443 en iptables (la imagen de Oracle solo permite el 22) y conservarlo tras reiniciar
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save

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

| Variable                               | Valor                                                                                                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL_*` (6)                   | Cadenas **pooled** de la rama **`produccion`** de cada proyecto, con `sslmode=require` y sin `&channel_binding=require`. Rol `svc_<servicio>` si los creaste (§0.3). En producción el servicio no arranca sin `sslmode=require` |
| `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` | Los dos valores de `openssl rand`, distintos entre sí y distintos a los de tu equipo                                                                                                                                            |
| `CORS_ORIGIN`, `ALLOWED_ORIGINS`       | `https://plataforma-bd.duckdns.org` (tu dominio exacto, con `https://`)                                                                                                                                                         |
| `COOKIE_SECURE`                        | `true`                                                                                                                                                                                                                          |
| `SITE_ADDRESS`                         | `plataforma-bd.duckdns.org` (sin `https://`; Caddy pide el certificado para este nombre)                                                                                                                                        |
| `REPORT_CUTOFF_DATE`                   | `2026-10-31`                                                                                                                                                                                                                    |
| `APP_TIMEZONE`                         | `America/Bogota`                                                                                                                                                                                                                |
| `VITE_DEMO_MODE`                       | `false`                                                                                                                                                                                                                         |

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

El trabajo **Desplegar en Oracle Cloud** de `.github/workflows/ci.yml` corre solo en push a `main` y solo si pasaron gitleaks, calidad, Playwright e imágenes. Mientras falten los secretos, se omite con un aviso.

**a) Llave exclusiva para el CI.** En PowerShell, en tu equipo:

```powershell
ssh-keygen -t ed25519 -N '""' -C "github-despliegue" -f "$env:USERPROFILE\.ssh\github-despliegue"
Get-Content "$env:USERPROFILE\.ssh\github-despliegue.pub"
```

**b) Autorizarla en el servidor solo para desplegar.** En el servidor, agrega una línea al final de `~/.ssh/authorized_keys` (con `nano ~/.ssh/authorized_keys`), pegando la llave pública después del prefijo:

```
command="/home/ubuntu/ProyectoFinalBD/plataforma/deploy/desplegar.sh",restrict ssh-ed25519 AAAA…(tu llave pública)… github-despliegue
```

`command=` hace que esa llave **solo** pueda ejecutar el script de despliegue (sin consola, sin túneles), aunque alguien la robara. Tu llave personal de Oracle (la primera línea del archivo) sigue funcionando normal. No borres esa primera línea.

**c) Huella del servidor.** En el servidor, cambiando el nombre por tu dominio o IP (el mismo valor que pondrás en `DEPLOY_HOST`):

```bash
echo "plataforma-bd.duckdns.org $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
```

**d) Secretos en GitHub.** En el repositorio: **Settings → Secrets and variables → Actions → New repository secret**:

| Secreto              | Valor                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `DEPLOY_HOST`        | `plataforma-bd.duckdns.org` (o la IP pública)                                                                                     |
| `DEPLOY_SSH_KEY`     | El contenido completo de `github-despliegue` (la llave **privada**, sin `.pub`), incluidas las líneas `-----BEGIN…` y `-----END…` |
| `DEPLOY_KNOWN_HOSTS` | La línea que imprimió el paso c                                                                                                   |

Luego borra la llave privada de tu equipo si quieres (`github-despliegue`): ya solo la necesita GitHub. Si la pierdes, generas otra y repites a–d.

**e) Probar.** Haz cualquier cambio, commit y push a `main`. En la pestaña **Actions** verás los cinco trabajos; el último muestra la salida de `desplegar.sh`. Si el despliegue falla (un servicio no arranca), el trabajo queda en rojo con los últimos logs, y el resto de contenedores sigue con lo que ya corría.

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

Monitoreo sugerido: un chequeo externo gratuito (UptimeRobot) a `https://<dominio>/api/estado` cada 5 minutos; además evita que la instancia parezca inactiva.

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
- [ ] Lista de seguridad e iptables: solo 22, 80 y 443.
- [ ] `https://` carga con candado; `http://` redirige.
- [ ] `/docs` de los servicios no es accesible (no se publican; además `NODE_ENV=production` los apaga).
- [ ] `docker compose ps` todo sano; `/api/estado` todo `"lista"`.
- [ ] El `.env` del servidor tiene permisos `600` y no está en el repositorio.
- [ ] Secretos `DEPLOY_*` creados; la llave del CI tiene `command=` y `restrict` en `authorized_keys`.
- [ ] Un push de prueba a `main` terminó con el trabajo _Desplegar en Oracle Cloud_ en verde.
