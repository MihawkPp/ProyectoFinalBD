# Proyecto Final de Bases de Datos — Plataforma empresarial distribuida

Sistema de información para una empresa comercial con **4 sedes y 6 almacenes**: catálogo, inventarios y transferencias, compras, ventas (pedidos, pagos y devoluciones), identidad y reportes corporativos.

El proyecto tiene dos partes:

1. **El diseño de la base de datos** (lo evaluado): modelo entidad-relación, diccionario de datos, fragmentación y los scripts SQL para **6 proyectos Neon (PostgreSQL 17)**, uno por dominio, con reportes integrados mediante `postgres_fdw`.
2. **Una aplicación web funcional** construida sobre esas bases **sin modificar los scripts evaluados**: 6 microservicios, un gateway y una interfaz en React.

> **Sitio publicado:** **https://plataforma-bd.duckdns.org**
>
> Las credenciales de acceso las entrega el equipo. Los usuarios de demostración del enunciado están desactivados en el sitio publicado.

## Contenido del repositorio

| Carpeta                            | Qué contiene                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| [`Documentacion/`](Documentacion/) | Entregables escritos: descripción, diagramas, diccionario, fragmentación, resultados y conclusiones |
| [`scripts/`](scripts/)             | Scripts SQL de la entrega (`00`–`08`, `10`) y su guía de ejecución en Neon                          |
| [`plataforma/`](plataforma/)       | La aplicación: microservicios, gateway, web, pruebas, contenedores y documentación técnica          |

### Documentación entregada

| #   | Documento                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------ |
| 01  | [Documento de descripción](<Documentacion/01_Documento de Descripción.pdf>)                            |
| 02  | [Diagrama de microservicios](Documentacion/02_diagrama_microservicios.jpg)                             |
| 03  | [Modelo entidad-relación](Documentacion/03_entidad-relacion.pdf)                                       |
| 04  | [Diccionario de datos](Documentacion/04_diccionarioV2.pdf)                                             |
| 05  | [Esquemas y fragmentos](Documentacion/05_esquemas_fragmentos.pdf)                                      |
| 12  | [Resultados y evidencias](<Documentacion/12_Resultados_y_evidencias (2).pdf>)                          |
| 13  | [Análisis de resultados](Documentacion/13_Analisis_de_resultados.pdf)                                  |
| 14  | [Instalación](Documentacion/14_instalacion.pdf)                                                        |
| 15  | [Conclusiones, limitaciones y extensiones](Documentacion/15_Conclusiones_limitaciones_extensiones.pdf) |

### Scripts SQL

| Script                              | Proyecto Neon         | Propósito                                              |
| ----------------------------------- | --------------------- | ------------------------------------------------------ |
| `00_roles_neon.sql`                 | todos                 | Roles de grupo y logins de demostración                |
| `01_catalogo_neon.sql`              | `empresa-catalogo`    | Sedes, almacenes, productos, proveedores y clientes    |
| `02_identidad_neon.sql`             | `empresa-identidad`   | Empleados, usuarios y auditoría de accesos             |
| `03_inventarios_neon.sql`           | `empresa-inventarios` | Existencias por almacén y transferencias               |
| `04_compras_neon.sql`               | `empresa-compras`     | Órdenes de compra y recepciones                        |
| `05_ventas_neon.sql`                | `empresa-ventas`      | Pedidos (particionados por sede), pagos y devoluciones |
| `06_reportes_neon.sql`              | `empresa-reportes`    | Servidores FDW y vistas corporativas                   |
| `07_consultas_neon.sql`             | `empresa-reportes`    | Consultas Q01–Q20                                      |
| `08_pruebas_neon.sql`               | todos                 | Pruebas de restricciones y permisos                    |
| `10_verificacion_reportes_neon.sql` | `empresa-reportes`    | Verificación de las vistas (solo lectura)              |

Orden de ejecución y detalles en [`scripts/README_NEON.md`](scripts/README_NEON.md).

## Arquitectura de la aplicación

![Diagrama de microservicios](Documentacion/02_diagrama_microservicios.jpg)

```
Navegador ─HTTPS─▶ Caddy (web + TLS) ─/api─▶ gateway ─┬▶ catalogo    ─▶ Neon empresa-catalogo
                                                      ├▶ identidad   ─▶ Neon empresa-identidad
                                                      ├▶ inventarios ─▶ Neon empresa-inventarios
                                                      ├▶ compras     ─▶ Neon empresa-compras
                                                      ├▶ ventas      ─▶ Neon empresa-ventas
                                                      └▶ reportes    ─▶ Neon empresa-reportes ══FDW══▶ las otras 5
```

- **Un proyecto Neon por servicio.** Ningún servicio toca la base de otro; se comunican por HTTP interno.
- **El gateway es el único punto público:** verifica el token, aplica la matriz de permisos por rol y audita los accesos.
- **Sagas con outbox** para las operaciones que cruzan servicios (recepción de compras, despacho de pedidos y aprobación de devoluciones), con reintentos idempotentes.
- **Reportes** de solo lectura sobre las 10 vistas de `06`, exportables a CSV, y un laboratorio que ejecuta las consultas Q01–Q20 de `07`.
- **Seis roles:** Administrador, Gerencia, Inventario, Compras, Vendedor y Auditor. Inventario y Vendedor solo ven su sede.

**Tecnologías:** Node.js 22, TypeScript, Fastify, Zod y `pg` en el servidor; React 18, Vite, Tailwind CSS y TanStack Query en la web; Vitest y Playwright para pruebas; Docker Compose y Caddy para el despliegue; GitHub Actions para la integración continua.

## Despliegue

La aplicación publicada corre en una instancia **AWS EC2** con Docker Compose: los 6 servicios y el gateway quedan en una red interna, y solo **Caddy** expone los puertos 80 y 443, con HTTPS automático (Let's Encrypt). El sitio usa la rama `production` de los proyectos Neon; el desarrollo local usa ramas `dev`.

**Despliegue continuo:** cada `push` a `main` pasa por la integración continua de GitHub Actions (gitleaks, integridad de los scripts, lint, tipos, pruebas de integración contra una réplica de las 6 bases, Playwright y construcción de las imágenes). Si todo pasa, el servidor se actualiza solo por SSH. El detalle está en la [guía de despliegue](plataforma/docs/despliegue.md).

### Flujo de trabajo con ramas

- **`main`**: lo publicado. Solo recibe cambios por pull request desde `dev`, y cada fusión se despliega sola.
- **`dev`**: integración. Recibe los pull requests de las ramas de trabajo y ahí se prueba todo junto.
- **Ramas de trabajo** (`feat/…`, `fix/…`): salen de `dev`, una por cambio, y vuelven a `dev` por pull request con la integración continua en verde.

```bash
git checkout dev && git pull
git checkout -b feat/nombre-del-cambio
# ... cambios, pruebas locales (pnpm check dentro de plataforma/) ...
git push -u origin feat/nombre-del-cambio   # luego, pull request hacia dev en GitHub
```

## Ejecutar la aplicación

Todo se hace dentro de `plataforma/`:

```bash
cd plataforma
pnpm install
cp .env.example .env   # completar cadenas de Neon y secretos (nunca se suben al repositorio)
pnpm dev               # servicios + gateway + web en http://localhost:5173
```

| Guía                                                   | Para qué                                              |
| ------------------------------------------------------ | ----------------------------------------------------- |
| [README técnico](plataforma/README.md)                 | Resumen de la aplicación, estructura y comandos       |
| [Instalación](plataforma/docs/instalacion.md)          | Instalar desde cero: Neon, scripts, `.env` y arranque |
| [Despliegue](plataforma/docs/despliegue.md)            | Publicar en AWS EC2 con despliegue automático         |
| [Manual de usuario](plataforma/docs/manual-usuario.md) | Uso de cada módulo según el rol                       |
| [API](plataforma/docs/api.md)                          | Rutas, convenciones y errores                         |
| [Arquitectura](plataforma/docs/arquitectura.md)        | Sagas, BFF y seguridad por capas                      |
| [Decisiones](plataforma/docs/decisiones.md)            | Decisiones de diseño tomadas en cada fase             |
| [Contrato de datos](plataforma/docs/data-contract.md)  | Modelo de datos que usa la aplicación                 |

> Los scripts evaluados están copiados sin cambios en `plataforma/db/` y su integridad se verifica byte a byte con `db/CHECKSUMS.sha256`. Lo que la aplicación necesita fuera del modelo (tablas `app_*`, roles de servicio) va aparte, en `plataforma/db/09_*`.

## Seguridad

Ningún secreto está en el repositorio: las cadenas de conexión y las claves viven en variables de entorno, y gitleaks revisa cada push en la integración continua. Las contraseñas de los usuarios de demostración son públicas porque forman parte del enunciado; por eso se desactivan antes de publicar la aplicación.
