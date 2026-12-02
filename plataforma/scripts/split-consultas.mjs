// Genera db/consultas/Q01.sql … Q20.sql y db/consultas/manifest.json a partir de db/07_consultas_neon.sql
// (que NO se modifica). Parte por las cabeceras `-- Qnn:`; la Q18 (Q18a EXCEPT + Q18b INTERSECT) queda como
// una entrada con dos partes. Si manifest.json ya existe, conserva `interpretacion` y `revisado` de cada
// consulta: las interpretaciones las valida el autor (son parte de la entrega académica).
// Uso: node scripts/split-consultas.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const origen = readFileSync(join(raiz, 'db/07_consultas_neon.sql'), 'utf8').replace(/\r\n/g, '\n');
const destino = join(raiz, 'db/consultas');
mkdirSync(destino, { recursive: true });

/** Borradores redactados a partir del resultado real en la rama principal (2026-10-31). revisado: false. */
const BORRADORES = {
  1: 'Valoriza el inventario por sede y producto (existencias × precio de lista). En Sede Norte los productos de mayor precio (SKU-0077 a SKU-0080, de Tecnología, Seguridad, Deportes y Hogar) concentran el mayor valor inmovilizado; varios de ellos están INACTIVOS y aun así tienen stock, lo que sugiere liquidarlos.',
  2: 'Lista las combinaciones almacén–producto en nivel AGOTADO o bajo el mínimo, ordenadas por unidades faltantes. Los casos más críticos están en el Centro de Distribución (CD Mayorista y CD Devoluciones y Mermas) con existencia 0 frente a un mínimo de 10.',
  3: 'Productos ACTIVOS que no tienen fila de inventario en alguna sede (NOT EXISTS). Solo aparece Sede Sur con los productos 73 a 76: el surtido de Sur no incluye los ids mayores a 72.',
  4: 'Top 5 de productos más vendidos por sede y mes con DENSE_RANK: los empates comparten puesto (p. ej. dos productos en el puesto 4 de Sede Norte en mayo), por eso un mes puede mostrar más de cinco filas.',
  5: 'Ventas mensuales por sede y variación porcentual frente al mes anterior (LAG). El primer mes no tiene base de comparación; Sede Norte muestra alta volatilidad (de −29 % en junio a +70,76 % en julio y −39,18 % en octubre, mes de corte incompleto).',
  6: 'Clientes que compraron en más de una sede (GROUP BY + HAVING). Los primeros compraron en las cuatro sedes; son candidatos a un programa de fidelización corporativo.',
  7: 'Pedidos no anulados con saldo pendiente (total − pagos CONFIRMADO). Los saldos más altos corresponden a pedidos PENDIENTE sin ningún pago, concentrados en Sede Sur y el Centro de Distribución.',
  8: 'Pedidos con tres o más productos distintos (HAVING), es decir, las compras más diversificadas; predominan Sede Sur y el Centro de Distribución.',
  9: 'Pedidos abiertos (PENDIENTE o CONFIRMADO) con más de 15 días de antigüedad a la fecha de corte. Hay pedidos de mayo con más de 175 días sin completarse: señal de cuellos de botella en despacho o de pedidos que deberían anularse.',
  10: 'Compara la demanda de pedidos abiertos con el inventario del almacén que los atiende. Las filas en DEFICIT_PARA_DESPACHO (p. ej. SKU-0020 en Almacén Norte: demanda 16, stock 3) no se pueden despachar completas sin reabastecer o trasladar.',
  11: 'Cumplimiento por proveedor: órdenes recibidas a tiempo y retraso promedio. Los proveedores 5 y 10 no entregaron ninguna orden en plazo (2,5 días de retraso promedio); los demás cumplen en 5 de 6 órdenes.',
  12: 'Detalle de compras pendientes por orden y producto (solicitado − recibido). Incluye órdenes PARCIAL con la mitad recibida y órdenes EMITIDA sin recepción.',
  13: 'Transferencias DESPACHADA aún no recibidas y los días en tránsito a la fecha de corte. Todas salen del CD Principal; la más antigua lleva 49 días, lo que amerita seguimiento logístico.',
  14: 'Transferencias recibidas con diferencia entre lo enviado y lo recibido. Solo la transferencia 4 (CD → Sur) presenta faltantes: 2 unidades en SKU-0014 y SKU-0015.',
  15: 'Sugiere traslados entre sedes: origen con excedente sobre su mínimo y destino en cero. Por ejemplo, Sede Occidente podría enviar 10 unidades de SKU-0007 al Centro de Distribución.',
  16: 'Productos con stock y sin ventas en los últimos 90 días (NOT EXISTS). SKU-0073 y SKU-0011 inmovilizan 285 y 332 unidades (≈ 52,1 y 13,4 millones de pesos).',
  17: 'Tasa de devolución por producto (unidades devueltas / vendidas). Las tasas son bajas en general; la más alta es SKU-0017 (14,29 %), y Hogar y Decoración y Seguridad y Accesorios concentran los primeros puestos.',
  18: 'Dos partes. (a) EXCEPT: productos con inventario en Sede Norte y no en Sede Sur, los ids 73 a 80. (b) INTERSECT: 72 productos tienen inventario en ambas sedes. Juntas muestran que Sur maneja un surtido reducido frente a Norte.',
  19: 'Ranking de vendedores dentro de cada sede por valor facturado (RANK). En todas las sedes los dos vendedores tienen un número de pedidos parecido; la diferencia está en el valor promedio de cada pedido.',
  20: 'Consolidado corporativo por sede más una fila de total general (UNION ALL). El Centro de Distribución concentra el mayor stock y facturación, y es el origen de las 25 transferencias.',
};

const cab = /^-- Q(\d{2})([ab]?): (.+)$/gm;
const marcas = [...origen.matchAll(cab)];
if (marcas.length === 0) throw new Error('No se encontraron cabeceras -- Qnn:');
const partes = marcas.map((m, i) => {
  const fin = i + 1 < marcas.length ? marcas[i + 1].index : origen.length;
  const sql = origen
    .slice(m.index, fin)
    .replace(/\n+$/, '\n')
    // quita comentarios/encabezados de sección que no son de la consulta
    .replace(/\n-- =+[\s\S]*$/, '\n');
  return { n: Number(m[1]), sufijo: m[2], titulo: m[3].trim(), sql };
});

const previo = existsSync(join(destino, 'manifest.json'))
  ? new Map(JSON.parse(readFileSync(join(destino, 'manifest.json'), 'utf8')).map((e) => [e.n, e]))
  : new Map();

const manifest = [];
for (let n = 1; n <= 20; n++) {
  const ps = partes.filter((p) => p.n === n);
  if (ps.length === 0) throw new Error(`Falta la consulta Q${n}`);
  const archivo = `Q${String(n).padStart(2, '0')}.sql`;
  writeFileSync(join(destino, archivo), ps.map((p) => p.sql.trimEnd() + '\n').join('\n'));
  const titulo =
    ps.length > 1 ? ps[0].titulo.replace(/\s*\([^)]*\)\s*$/, '') + ' (EXCEPT / INTERSECT)' : ps[0].titulo;
  const ant = previo.get(n);
  manifest.push({
    n,
    archivo,
    titulo: ps.length > 1 ? 'Surtido Sede Norte vs Sede Sur (EXCEPT / INTERSECT)' : titulo,
    ...(ps.length > 1
      ? { partes: ps.map((p) => ({ id: `Q${String(n).padStart(2, '0')}${p.sufijo}`, titulo: p.titulo })) }
      : {}),
    interpretacion: ant?.interpretacion ?? BORRADORES[n] ?? '',
    revisado: ant?.revisado ?? false,
  });
}
writeFileSync(join(destino, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`db/consultas: ${manifest.length} consultas (${partes.length} sentencias)`);
