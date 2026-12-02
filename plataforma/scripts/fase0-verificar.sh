#!/usr/bin/env bash
# =====================================================================
# fase0-verificar.sh — Reconocimiento de solo lectura contra Neon (Fase 0)
#
#   1. Conteos esperados (§4) por proyecto, con u_auditor.
#   2. pgcrypto, servidores FDW, USER MAPPING y qué roles pueden leer fdw_*.
#   3. 10_verificacion_reportes_neon.sql:
#        - con u_auditor: solo los chequeos que usan vistas (las tablas fdw_*
#          fallan con "user mapping not found" para cualquier rol sin mapeo).
#        - completo, si se define REPORTES_OWNER_URL (neondb_owner, solo lectura
#          de hecho: el script 10 no escribe).
#   4. Genera docs/data-contract.generated.md.
#
# Variables (en .env local, nunca en el repo):
#   AUDITOR_URL_CATALOGO … AUDITOR_URL_REPORTES   (u_auditor, rama main o dev)
#   REPORTES_OWNER_URL                             (opcional)
# Salida: docs/fase0/verificacion-<fecha>.txt (sin cadenas de conexión).
# =====================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$ROOT/docs/fase0"
OUT="$ROOT/docs/fase0/verificacion-$(date +%Y%m%d-%H%M).txt"
exec > >(tee "$OUT") 2>&1

for s in catalogo identidad inventarios compras ventas reportes; do
  v="AUDITOR_URL_${s^^}"; [[ -n "${!v:-}" ]] || { echo "falta $v"; exit 1; }
done
q() { psql "$1" -X -v ON_ERROR_STOP=1 -P pager=off "${@:2}"; }

echo "== 1. Conteos por proyecto (u_auditor) =="
q "$AUDITOR_URL_CATALOGO" -c "
  select 'sedes' t, count(*) n, 4 esperado from sedes union all
  select 'almacenes', count(*), 6 from almacenes union all
  select 'categorias', count(*), 5 from categorias union all
  select 'productos', count(*), 80 from productos union all
  select 'productos ACTIVO', count(*) filter (where estado='ACTIVO'), 76 from productos union all
  select 'productos INACTIVO (77-80)', count(*) filter (where estado='INACTIVO' and id_producto between 77 and 80), 4 from productos union all
  select 'producto_proveedor', count(*), 110 from producto_proveedor union all
  select 'proveedores', count(*), 10 from proveedores union all
  select 'clientes', count(*), 100 from clientes"
q "$AUDITOR_URL_IDENTIDAD" -c "
  select 'empleados' t, count(*) n, 20 esperado from empleados union all
  select 'usuarios', count(*), 20 from usuarios union all
  select 'auditoria_accesos', count(*), 40 from auditoria_accesos" \
  -c "select u.nombre_usuario, u.rol, e.id_sede, u.estado, e.estado estado_empleado
      from usuarios u join empleados e using (id_empleado) order by u.id_usuario" \
  -c "select extname, extversion from pg_extension where extname='pgcrypto'"
q "$AUDITOR_URL_INVENTARIOS" -c "
  select 'inventarios' t, count(*) n, 472 esperado from inventarios union all
  select 'inventarios Sur id>72', count(*) filter (where id_sede=2 and id_producto>72), 0 from inventarios union all
  select 'transferencias', count(*), 25 from transferencias union all
  select 'detalle_transferencia', count(*), 50 from detalle_transferencia" \
  -c "select estado, count(*) from transferencias group by 1 order by 1"
q "$AUDITOR_URL_COMPRAS" -c "
  select 'ordenes_compra' t, count(*) n, 60 esperado from ordenes_compra union all
  select 'detalle_orden_compra', count(*), 120 from detalle_orden_compra union all
  select 'recepciones_compra', count(*), 50 from recepciones_compra union all
  select 'detalle_recepcion', count(*), 100 from detalle_recepcion" \
  -c "select estado, count(*) from ordenes_compra group by 1 order by 1"
q "$AUDITOR_URL_VENTAS" -c "
  select 'pedidos_venta' t, count(*) n, 320 esperado from pedidos_venta union all
  select 'devoluciones', count(*), 20 from devoluciones union all
  select 'pedidos con 2 pagos CONFIRMADO', (select count(*) from (select 1 from pagos where estado='CONFIRMADO' group by id_sede,id_pedido having count(*)>1) x), 52" \
  -c "select estado, count(*) from pedidos_venta group by 1 order by 1" \
  -c "select estado, count(*) from pagos group by 1 order by 1"

echo "== 2. FDW en empresa-reportes =="
q "$AUDITOR_URL_REPORTES" \
  -c "select s.srvname, (select split_part(o,'=',2) from unnest(s.srvoptions) o where o like 'host=%') host from pg_foreign_server s order by 1" \
  -c "select srvname, usename from pg_user_mappings order by 1,2" \
  -c "select r.rolname,
             bool_or(has_table_privilege(r.oid, ft.ftrelid, 'SELECT')) as select_en_fdw,
             exists (select 1 from pg_user_mappings m where m.usename in (r.rolname,'public')) as tiene_mapeo
      from pg_roles r cross join pg_foreign_table ft
      where r.rolname ~ '^(r_|u_|svc_|neondb_owner)'
      group by r.oid, r.rolname order by 1"

echo "== 3a. 10_verificacion (chequeos sobre vistas, u_auditor) =="
q "$AUDITOR_URL_REPORTES" \
  -c "select viewname from pg_views where schemaname='public' and viewname like 'vista_%' order by 1" \
  -c "select 'vista_inventario_por_sede' v, count(*) from vista_inventario_por_sede
      union all select 'vista_alertas_reabastecimiento', count(*) from vista_alertas_reabastecimiento
      union all select 'vista_productos_sin_inventario', count(*) from vista_productos_sin_inventario
      union all select 'vista_ventas_mensuales_por_sede', count(*) from vista_ventas_mensuales_por_sede
      union all select 'vista_pedidos_pendientes', count(*) from vista_pedidos_pendientes
      union all select 'vista_saldos_pendientes', count(*) from vista_saldos_pendientes
      union all select 'vista_compras_pendientes', count(*) from vista_compras_pendientes
      union all select 'vista_transferencias_en_transito', count(*) from vista_transferencias_en_transito
      union all select 'vista_devoluciones_por_producto', count(*) from vista_devoluciones_por_producto
      union all select 'vista_reporte_corporativo', count(*) from vista_reporte_corporativo order by 1" \
  -c "select sum(total_facturado) total_en_vista from vista_reporte_corporativo" \
  -c "select * from vista_reporte_corporativo order by id_sede"
echo "-- Prueba esperada de fallo con u_auditor (tabla fdw_* directa):"
psql "$AUDITOR_URL_REPORTES" -X -c "select count(*) from fdw_catalogo.sedes" 2>&1 | head -1 || true

if [[ -n "${REPORTES_OWNER_URL:-}" ]]; then
  echo "== 3b. 10_verificacion completo (neondb_owner) =="
  psql "$REPORTES_OWNER_URL" -X -P pager=off -f "$ROOT/db/10_verificacion_reportes_neon.sql"
else
  echo "== 3b. omitido: define REPORTES_OWNER_URL para ejecutar 10_verificacion completo =="
fi

echo "== 4. data-contract =="
"$ROOT/scripts/gen-data-contract.sh" > "$ROOT/docs/data-contract.generated.md"
echo "✓ docs/data-contract.generated.md"
echo "Resultado guardado en ${OUT#$ROOT/}"
