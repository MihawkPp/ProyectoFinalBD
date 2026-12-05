// Carga del system prompt y de la base de conocimiento (archivos .md junto al servicio).
// En desarrollo y pruebas viven en services/asistente/{prompts,knowledge}; en el build, tsup los copia a dist/.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROLES, type Rol } from '@empresa/shared';

function ruta(relativa: string): string | null {
  for (const base of ['./', '../']) {
    const p = fileURLToPath(new URL(base + relativa, import.meta.url));
    if (existsSync(p)) return p;
  }
  return null;
}

function leer(relativa: string): string | null {
  const p = ruta(relativa);
  return p ? readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim() : null;
}

export interface Recursos {
  system: string;
  general: string;
  /** Guía adicional por rol (solo los roles que tienen archivo). */
  porRol: Partial<Record<Rol, string>>;
}

export function cargarRecursos(): Recursos {
  const system = leer('prompts/system.md');
  const general = leer('knowledge/general.md');
  if (!system || !general) throw new Error('Faltan prompts/system.md o knowledge/general.md del asistente.');
  const porRol: Partial<Record<Rol, string>> = {};
  for (const rol of ROLES) {
    const t = leer(`knowledge/rol_${rol}.md`);
    if (t) porRol[rol] = t;
  }
  return { system, general, porRol };
}

/** Marca de control del system prompt: nunca debe aparecer en una respuesta. */
export function canarioDe(system: string): string {
  const m = /LARA-CANARIO-[A-Za-z0-9_-]+/.exec(system);
  if (!m) throw new Error('El system prompt del asistente no tiene marca de control.');
  return m[0];
}
