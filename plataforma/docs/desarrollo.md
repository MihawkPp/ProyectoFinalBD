# Desarrollo

## Fase 0 en tu equipo (solo lectura sobre Neon)

Requisitos: `psql` ≥ 14, `jq`, `neonctl` (`npm i -g neonctl`) y Bash.

```bash
cp .env.example .env          # rellena AUDITOR_URL_* (u_auditor) y, si quieres, REPORTES_OWNER_URL
set -a; source .env; set +a
scripts/fase0-verificar.sh    # conteos, FDW, mapeos, 10_verificacion y docs/data-contract.generated.md
```

El rol `u_auditor` no puede escribir ni leer `password_hash`. `REPORTES_OWNER_URL` (neondb_owner de empresa-reportes) solo se usa para correr `10_verificacion_reportes_neon.sql` completo, que es de solo lectura.

## Ramas Neon

```bash
export NEON_API_KEY=...       # nunca en el repositorio
scripts/branches.sh create    # dev y test en los 6 proyectos (desde main)
scripts/branches.sh env dev   # .env.dev (600) con cadenas pooled y _DIRECT
scripts/branches.sh repoint dev   # reportes@dev lee las ramas dev (no las de main)
scripts/branches.sh reset-test    # antes de cada corrida de integración
```

Las ramas heredan datos, roles y contraseñas de `main`. Una rama de `empresa-reportes` hereda los `CREATE SERVER` que apuntan a los hosts de **main**: por eso `repoint` es obligatorio después de crear o restablecer una rama.

## Scripts db/09 (aplicar primero en dev)

```bash
set -a; source .env.dev; set +a
for s in identidad inventarios compras ventas; do
  psql "$(eval echo \$DATABASE_URL_${s^^}_DIRECT)" -v servicio=$s -f db/09_app_tables.sql
done
# luego db/09_service_roles_neon.sql en los 5 operativos y por último en reportes (ver cabecera del script)
```

## Integridad de los scripts evaluados

`db/CHECKSUMS.sha256` registra los SHA-256 de `db/00`–`08` y `10` tal como se recibieron:

```bash
(cd db && sha256sum -c CHECKSUMS.sha256)
```
