#!/usr/bin/env node
// Genera db/sql-editor/09_app_tables_<servicio>.sql a partir de db/09_app_tables.sql,
// sin los metacomandos de psql (\if, \set, \gset…), para pegarlos en el SQL Editor de Neon.
// Uso: node scripts/sql-editor.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fuente = readFileSync(join(raiz, 'db', '09_app_tables.sql'), 'utf8').replace(/\r\n/g, '\n');

const banderas = (s) => ({
  es_identidad: s === 'identidad',
  es_inventarios: s === 'inventarios',
  usa_idempotencia: ['compras', 'ventas', 'inventarios'].includes(s),
  usa_outbox: ['compras', 'ventas'].includes(s),
});

const proyectos = {
  identidad: 'empresa-identidad',
  inventarios: 'empresa-inventarios',
  compras: 'empresa-compras',
  ventas: 'empresa-ventas',
};

// Solo desde BEGIN hasta el final; el encabezado y la validación de -v servicio son propios de psql.
const cuerpo = fuente.slice(fuente.indexOf('\nBEGIN;') + 1).split('\n');

const salida = join(raiz, 'db', 'sql-editor');
mkdirSync(salida, { recursive: true });

for (const [servicio, proyecto] of Object.entries(proyectos)) {
  const b = banderas(servicio);
  const pila = [];
  const lineas = [];
  for (const linea of cuerpo) {
    const si = linea.match(/^\\if :(\w+)/);
    if (si) {
      pila.push(Boolean(b[si[1]]));
      continue;
    }
    if (/^\\else/.test(linea)) {
      pila.push(!pila.pop());
      continue;
    }
    if (/^\\endif/.test(linea)) {
      pila.pop();
      continue;
    }
    if (pila.every(Boolean)) lineas.push(linea);
  }
  const texto = lineas
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  const encabezado = `-- =====================================================================
-- 09_app_tables_${servicio}.sql  -  GENERADO por scripts/sql-editor.mjs; no editar a mano.
-- Fuente: db/09_app_tables.sql (servicio=${servicio}).
--
-- Dónde: consola de Neon → proyecto ${proyecto} → SQL Editor, rol neondb_owner.
-- Pega el archivo completo y ejecuta. Es idempotente (IF NOT EXISTS) y solo
-- crea tablas nuevas con prefijo app_; no toca las tablas del modelo.
-- Ejecútalo primero en la rama dev y luego en la rama que se publica.
-- =====================================================================

`;
  writeFileSync(join(salida, `09_app_tables_${servicio}.sql`), encabezado + texto + '\n');
  console.log(`db/sql-editor/09_app_tables_${servicio}.sql`);
}
