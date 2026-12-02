#!/usr/bin/env node
// Genera, a partir de db/06_reportes_neon.sql (que no se modifica), una copia que apunta los servidores
// FDW a bases locales e_<servicio> del mismo PostgreSQL. Solo para CI y réplicas locales: nunca para Neon.
// Uso: PGPASSWORD=... node scripts/fdw-local.mjs [--port 5432] [--host localhost] > /tmp/06_local.sql
// La contraseña del dueño se toma de PGPASSWORD (no se pasa por argumentos para que no quede en el historial).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const host = arg('host', 'localhost');
const port = arg('port', '5432');
const pwd = process.env.PGPASSWORD;
if (!pwd) {
  console.error('Defina PGPASSWORD con la contraseña de neondb_owner de la réplica local.');
  process.exit(1);
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let sql = readFileSync(resolve(raiz, 'db/06_reportes_neon.sql'), 'utf8');

let n = 0;
sql = sql.replace(
  /CREATE SERVER srv_(\w+)\s+FOREIGN DATA WRAPPER postgres_fdw\s+OPTIONS \([^)]*\);/g,
  (_m, s) => {
    n++;
    return `CREATE SERVER srv_${s}\n  FOREIGN DATA WRAPPER postgres_fdw\n  OPTIONS (host ${lit(host)}, port ${lit(port)}, dbname ${lit('e_' + s)}, sslmode 'disable');`;
  },
);
sql = sql.replace(/'<<PASSWORD_[A-Z]+>>'/g, () => lit(pwd));
if (n !== 5 || /<<[A-Z_]+>>/.test(sql.replace(/^--.*$/gm, ''))) {
  console.error(`No se pudo adaptar db/06 (servidores reemplazados: ${n}).`);
  process.exit(1);
}
process.stdout.write(sql);
