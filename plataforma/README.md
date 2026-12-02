# Plataforma empresarial — 6 microservicios sobre Neon

Aplicación web para una empresa comercial con 4 sedes y 6 almacenes. Cubre catálogo, inventarios y transferencias, compras, ventas, pagos, devoluciones, identidad y reportes corporativos. Está construida sobre las bases de datos del proyecto de Bases de Datos (carpeta `db/`), **que no se modifican**.

> **Valor añadido al proyecto académico.** Lo evaluado son los scripts SQL de `db/` (00–08, 10). La aplicación vive en archivos separados. Lo que necesita la app y está fuera del modelo evaluado va en `db/09_*` y lleva esa marca.

## Arquitectura

```
web (React) ──/api──▶ gateway :8080 ──▶ catalogo :4001    ─▶ Neon empresa-catalogo
                                      ├▶ identidad :4002   ─▶ Neon empresa-identidad
                                      ├▶ inventarios :4003 ─▶ Neon empresa-inventarios
                                      ├▶ compras :4004     ─▶ Neon empresa-compras
                                      ├▶ ventas :4005      ─▶ Neon empresa-ventas
                                      └▶ reportes :4006    ─▶ Neon empresa-reportes (vistas vía postgres_fdw)
```

Cada servicio se conecta **solo a su propio proyecto Neon**. Esta es una variante justificada del enunciado, que pedía una instancia con esquemas. Los datos de otros dominios se obtienen por HTTP entre servicios. Detalles en [docs/arquitectura.md](docs/arquitectura.md) y en las [decisiones](docs/decisiones.md).

## Estado

| Fase | Contenido                                                                            | Estado                                                  |
| ---- | ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| 0    | Reconocimiento, [contrato de datos](docs/data-contract.md), scripts `db/09_*`        | ✅ (verificado en réplica local; pendiente contra Neon) |
| 1    | Monorepo, `packages/shared`, `identidad`, `gateway`, esqueleto web                   | ✅                                                      |
| 2    | Catálogo (servicio y pantallas)                                                      | ✅                                                      |
| 3    | Inventarios: existencias, ajustes, kardex, movimientos idempotentes y transferencias | ✅                                                      |
| 4    | Compras: órdenes, recepciones con entrada a inventarios (saga) y pendientes          | ✅                                                      |
| 5    | Ventas: pedidos, pagos, despacho con salida de inventario y devoluciones (sagas)     | ✅                                                      |
| 6    | Reportes: 10 vistas con filtros y CSV, laboratorio SQL (Q01–Q20), tablero y BFF      | ✅                                                      |
| 7    | Administración, Docker + Caddy, Playwright (3 flujos), aislamiento, documentación    | ✅                                                      |

## Ejecutar en local

Instalación completa desde cero (Neon, scripts, `.env`, arranque y errores comunes): **[docs/instalacion.md](docs/instalacion.md)**. Resumen:

Requisitos: Node 22, pnpm 10 y las bases (ramas `dev` de Neon o una réplica local de `db/`).

```bash
pnpm install
cp .env.example .env            # completa DATABASE_URL_* (rama dev; neondb_owner o svc_* si los creaste), JWT_SECRET e INTERNAL_SERVICE_TOKEN
pnpm --filter @empresa/identidad dev &
pnpm --filter @empresa/catalogo dev &
pnpm --filter @empresa/inventarios dev &   # necesita catalogo (CATALOGO_URL, por defecto http://localhost:4001)
pnpm --filter @empresa/compras dev &       # necesita catalogo, identidad e inventarios
pnpm --filter @empresa/ventas dev &        # necesita catalogo, identidad e inventarios
pnpm --filter @empresa/reportes dev &      # solo su base (lee las demás por FDW)
pnpm --filter @empresa/gateway dev &
pnpm --filter @empresa/web dev  # http://localhost:5173 (VITE_DEMO_MODE=true muestra las cuentas de demostración)
```

`pnpm check` (o `make check`) ejecuta integridad de `db/`, lint, formato, tipos, pruebas, build y búsqueda de secretos.

Pruebas de punta a punta (Playwright, 3 flujos) contra una instalación en marcha, nunca contra producción:

```bash
E2E_BASE_URL=http://localhost:5173 E2E_PASSWORD=<contraseña demo> pnpm --filter @empresa/e2e e2e   # + E2E_ESCRITURAS=1 solo en test/local
```

## Contenedores y despliegue

```bash
docker compose build && docker compose up -d     # 6 servicios + gateway + Caddy; solo Caddy publica 80/443
```

Imágenes `node:22-alpine`, usuario sin privilegios, solo lectura y 128 MB por servicio. Guía para AWS EC2 con HTTPS automático y despliegue en cada push; alternativa sin servidor en [docs/despliegue-cloudrun.md](docs/despliegue-cloudrun.md): [docs/despliegue.md](docs/despliegue.md).

## Documentación

| Documento                                   | Para qué                                              |
| ------------------------------------------- | ----------------------------------------------------- |
| [instalacion.md](docs/instalacion.md)       | Instalar desde cero (Neon, scripts, `.env`, arranque) |
| [despliegue.md](docs/despliegue.md)         | Publicar en AWS EC2 (despliegue automático por push)  |
| [manual-usuario.md](docs/manual-usuario.md) | Uso de cada módulo por rol                            |
| [api.md](docs/api.md)                       | Rutas, convenciones, roles y errores                  |
| [arquitectura.md](docs/arquitectura.md)     | Vista general, sagas, BFF y seguridad por capas       |
| [decisiones.md](docs/decisiones.md)         | Decisiones tomadas por fase (A–K)                     |
| [data-contract.md](docs/data-contract.md)   | Contrato de datos del modelo evaluado                 |

## Estructura

```
db/               scripts evaluados (solo lectura) + db/09_* de soporte de la app
packages/shared/  errores RFC 7807, JWT, matriz de permisos, pool pg, paginación, formato es-CO
services/         un microservicio por dominio (routes → services → repositories), reportes incluido
gateway/          único punto público (proxy, roles, auditoría, BFF)
web/              React + Vite + Tailwind (Dockerfile con Caddy)
e2e/              Playwright: acceso por rol, reportes y CSV, venta completa
deploy/           Caddyfile
scripts/          ramas Neon, verificación de Fase 0, contrato de datos, secretos
docs/             instalación, despliegue, manual de usuario, API, arquitectura, decisiones, contrato de datos
```

## Seguridad

Ningún secreto va en el repositorio. `.env` está ignorado y `.env.example` va sin valores. gitleaks corre en CI. Los 12 logins `u_*` de `00_roles_neon.sql` tienen contraseñas publicadas y se apagan antes de publicar la aplicación con `db/09_demo_logins_toggle.sql`.
