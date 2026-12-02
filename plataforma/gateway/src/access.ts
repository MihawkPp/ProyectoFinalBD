// Decide, por ruta pública, qué dominio es, si es lectura o escritura y si se audita.
import { puede, type AuthUser, type Dominio } from '@empresa/shared';

/** Módulos sensibles: también se auditan las lecturas. */
const SENSIBLES: ReadonlySet<Dominio> = new Set(['reportes', 'identidad']);

/** Verbos de transición: un POST a /…/confirmar es una actualización, no una inserción. */
const VERBOS_UPDATE = new Set([
  'confirmar',
  'despachar',
  'entregar',
  'anular',
  'rechazar',
  'aprobar',
  'cancelar',
  'recibir',
  'password',
]);

export type Accion = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

export function accionDe(method: string, path: string): Accion {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return 'SELECT';
  if (m === 'PUT' || m === 'PATCH') return 'UPDATE';
  if (m === 'DELETE') return 'DELETE';
  const last = path.split('?')[0]!.split('/').filter(Boolean).pop() ?? '';
  return VERBOS_UPDATE.has(last) ? 'UPDATE' : 'INSERT';
}

/** Reportes nunca escribe: sus POST (ejecutar una consulta fija) son lecturas. */
export function esLectura(dominio: Dominio, method: string): boolean {
  const m = method.toUpperCase();
  return dominio === 'reportes' || m === 'GET' || m === 'HEAD';
}

export function autorizado(user: AuthUser, dominio: Dominio, method: string): boolean {
  return puede(user.rol, dominio, esLectura(dominio, method) ? 'leer' : 'escribir');
}

export function debeAuditar(dominio: Dominio, method: string): boolean {
  return !esLectura(dominio, method) || SENSIBLES.has(dominio);
}

/** objeto_consultado ≤ 100 caracteres: dominio + ruta sin query string. */
export function objetoAuditado(dominio: Dominio, url: string): string {
  return `${dominio}:${url.split('?')[0]}`.slice(0, 100);
}
