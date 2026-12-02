# Despliegue en AWS EC2 con Docker Compose y Caddy

Resultado: una instancia EC2 con 8 contenedores (6 servicios, gateway y Caddy). Caddy es lo único expuesto a internet: sirve la web, obtiene el certificado HTTPS automáticamente y reenvía `/api` al gateway. Las bases siguen en Neon.

```
Internet ──443──▶ Caddy (web + TLS) ──▶ gateway:8080 ──▶ catalogo:4001 … reportes:4006 ──TLS──▶ Neon (6 proyectos)
```

## 0. Antes de empezar (obligatorio)

1. **Logins de demostración apagados.** Hay dos tipos y ambos tienen contraseñas conocidas:
   - Los logins de base de datos `u_*` de `00_roles_neon.sql`: apágalos con `psql "<cadena directa de neondb_owner>" -v estado=OFF -f db/09_demo_logins_toggle.sql` en cada proyecto.
   - Los usuarios de la aplicación sembrados (`user_1` … `user_21`): crea primero tu usuario administrador real en _Administración → Usuarios_, entra con él y luego **inactiva** los usuarios de demostración (o restablece sus contraseñas). No publiques la aplicación con esas cuentas activas.
2. **Roles de mínimo privilegio.** Ejecuta `db/09_service_roles_neon.sql` en cada proyecto (ver [instalación §10](instalacion.md#10-antes-de-publicar)) y usa `svc_<servicio>` en las `DATABASE_URL_*`, no `neondb_owner`.
3. **Rama de Neon.** Decide qué rama usa la instalación pública (`produccion` para datos reales o una rama dedicada). Las pruebas con escrituras (bloques B/C/D de `08`, Playwright con `E2E_ESCRITURAS=1`) **nunca** se ejecutan contra ella.
4. **Dominio.** Un registro DNS `A` (p. ej. `app.midominio.com`) apuntando a la IP elástica de la instancia.

## 1. Crear la instancia

| Opción         | Valor recomendado                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| AMI            | Ubuntu Server 24.04 LTS (x86_64)                                                                                          |
| Tipo           | `t3.small` (2 GB). Los 7 contenedores Node usan ~35 MB cada uno con tope de 128 MB.                                       |
| Región         | `us-east-1` (la misma de Neon: menos latencia)                                                                            |
| Disco          | 20 GB gp3                                                                                                                 |
| IP             | Elastic IP asociada                                                                                                       |
| Security group | Entrada **solo** 22 (desde tu IP), 80 y 443 (desde cualquier lugar). Nada más: el gateway y los servicios no se publican. |
| Par de llaves  | Nuevo, guárdalo fuera del repositorio                                                                                     |

## 2. Preparar el servidor

```bash
ssh -i ~/llaves/plataforma.pem ubuntu@<ip-elastica>
sudo apt-get update && sudo apt-get -y upgrade
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && newgrp docker
sudo apt-get install -y unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades
```

## 3. Copiar el proyecto y configurar

```bash
git clone <url-del-repositorio> plataforma && cd plataforma     # o sube plataforma-fase7.zip con scp
cp .env.example .env && chmod 600 .env && nano .env
```

En `.env` (nunca lo subas al repositorio ni lo copies a la imagen):

| Variable                               | Valor                                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` | Dos valores aleatorios distintos (`openssl rand -base64 48`). Nuevos, no los de tu equipo.                                           |
| `DATABASE_URL_*` (6)                   | Cadenas **pooled** de Neon con `sslmode=require` y rol `svc_<servicio>`. En producción el servicio no arranca sin `sslmode=require`. |
| `CORS_ORIGIN`, `ALLOWED_ORIGINS`       | `https://app.midominio.com`                                                                                                          |
| `COOKIE_SECURE`                        | `true`                                                                                                                               |
| `REPORT_CUTOFF_DATE`                   | `2026-10-31` (o la fecha de corte real)                                                                                              |
| `SITE_ADDRESS`                         | `app.midominio.com` (Caddy pide el certificado para este nombre)                                                                     |
| `VITE_DEMO_MODE`                       | `false`                                                                                                                              |

## 4. Construir y arrancar

```bash
docker compose build
docker compose up -d
docker compose ps            # todos "healthy"; web "running"
curl -s https://app.midominio.com/api/estado
```

`/api/estado` debe mostrar los seis servicios como `"lista"`. La primera petición puede tardar unos segundos si Neon estaba suspendido.

Cada contenedor de servicio corre como usuario `node`, con sistema de archivos de solo lectura, sin capacidades de Linux, `no-new-privileges` y 128 MB de memoria. Caddy guarda certificados en el volumen `caddy_data`.

## 5. Operación

| Tarea                                     | Comando                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Ver logs (JSON, sin cadenas de conexión)  | `docker compose logs -f --tail=100 gateway`                                            |
| Actualizar a una versión nueva            | `git pull && docker compose build && docker compose up -d`                             |
| Reiniciar un servicio tras cambiar `.env` | `docker compose up -d --force-recreate ventas`                                         |
| Estado                                    | `docker compose ps` y `curl -s https://app.midominio.com/api/estado`                   |
| Uso de memoria                            | `docker stats --no-stream`                                                             |
| Copias de seguridad                       | Neon: historial y ramas (punto en el tiempo). La instancia no guarda datos de negocio. |

Monitoreo sugerido: un chequeo externo (UptimeRobot, CloudWatch Synthetics) a `https://app.midominio.com/api/estado` cada 5 minutos.

## 6. Construir detrás de un proxy corporativo

Si la red inspecciona TLS y `pnpm install` falla con `SELF_SIGNED_CERT_IN_CHAIN`, pasa el certificado como **secreto de build** (no queda en la imagen):

```bash
docker build --secret id=ca,src=/ruta/ca-corporativa.crt --build-arg APP=services/catalogo --build-arg PORT=4001 -t plataforma/catalogo .
```

## 7. Lista de verificación final

- [ ] Logins de demostración inactivos o con contraseñas cambiadas.
- [ ] `DATABASE_URL_*` con `svc_<servicio>` y `sslmode=require`; ninguna apunta a una rama de pruebas.
- [ ] `COOKIE_SECURE=true`, `CORS_ORIGIN`/`ALLOWED_ORIGINS` con el dominio exacto.
- [ ] Security group: solo 22 (tu IP), 80 y 443.
- [ ] `https://` carga con candado; `http://` redirige.
- [ ] `/docs` de los servicios no es accesible (no se publican; además `NODE_ENV=production` los apaga).
- [ ] `docker compose ps` todo sano; `/api/estado` todo `"lista"`.
- [ ] El `.env` del servidor tiene permisos `600` y no está en el repositorio.
