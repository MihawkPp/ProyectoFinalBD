// Busca secretos en los archivos versionados: usa gitleaks si está instalado;
// si no, aplica las mismas dos reglas propias sobre `git ls-files`.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const gl = spawnSync('gitleaks', ['version'], { encoding: 'utf8' });
if (gl.status === 0) {
  const r = spawnSync('gitleaks', ['git', '.', '--no-banner', '--redact', '--config', '.gitleaks.toml'], {
    stdio: 'inherit',
  });
  process.exit(r.status ?? 1);
}

console.warn(
  'gitleaks no está instalado: se usa la verificación básica (instálelo para la verificación completa).',
);
// .gitleaks.toml contiene, en su lista de permitidos, el ejemplo de contraseña del PDF de instalación.
const allow = [/^db\/README_NEON\.md$/, /^db\/00_roles_neon\.sql$/, /\.env\.example$/, /^\.gitleaks\.toml$/];
const rules = [
  { id: 'neon', re: /npg_[A-Za-z0-9]{8,}/ },
  { id: 'postgres-url', re: /postgres(?:ql)?:\/\/[A-Za-z0-9_.-]+:([^@\s'"<>$]{6,})@[A-Za-z0-9.-]+/ },
];
let tracked = [];
try {
  tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  console.error('No es un repositorio git.');
  process.exit(1);
}
let found = 0;
for (const f of tracked) {
  if (allow.some((a) => a.test(f))) continue;
  let text;
  try {
    text = readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  text.split('\n').forEach((line, i) => {
    for (const r of rules) {
      if (r.re.test(line) && !/localonly|<PASSWORD>|PASS@ep-|ci_owner_password/.test(line)) {
        console.error(`posible secreto (${r.id}) en ${f}:${i + 1}`);
        found++;
      }
    }
  });
}
if (found) process.exit(1);
console.log('Sin secretos detectados en archivos versionados.');
