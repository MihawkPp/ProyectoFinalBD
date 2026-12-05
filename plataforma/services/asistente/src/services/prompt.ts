// System prompt en 3 bloques:
//  1. estático (instrucciones + general.md), con cache_control: idéntico para todos los usuarios;
//  2. estático por rol (rol_<ROL>.md), con cache_control; se omite si el rol no tiene archivo;
//  3. dinámico SIN caché, construido desde el token verificado: fecha, rol y sede propia. Es solo informativo:
//     los permisos los aplican el ejecutor de herramientas y los servicios, nunca el prompt.
import { DOMINIOS, MATRIZ, todayBogota, type AuthUser, type Dominio, type Rol } from '@empresa/shared';
import type { Recursos } from '../recursos';

export interface BloqueSistema {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export const ROL_LABEL: Record<Rol, string> = {
  ADMINISTRADOR: 'Administrador',
  GERENCIA: 'Gerencia',
  INVENTARIO: 'Inventario',
  COMPRAS: 'Compras',
  VENDEDOR: 'Vendedor',
  AUDITOR: 'Auditor',
};

const MODULO: Record<Dominio, string> = {
  catalogo: 'Catálogo',
  inventarios: 'Inventario',
  compras: 'Compras',
  ventas: 'Ventas',
  reportes: 'Reportes',
  identidad: 'Administración',
};

const ddmmaaaa = (iso: string) => iso.split('-').reverse().join('/');

export class ConstructorPrompt {
  private readonly estatico: BloqueSistema;

  constructor(private readonly r: Recursos) {
    this.estatico = {
      type: 'text',
      text: `${r.system}\n\n---\n\n# Base de conocimiento\n\n${r.general}`,
      cache_control: { type: 'ephemeral' },
    };
  }

  sistema(user: Pick<AuthUser, 'rol'>, sedeNombre: string | null, ahora: Date): BloqueSistema[] {
    const bloques: BloqueSistema[] = [this.estatico];
    const guia = this.r.porRol[user.rol];
    if (guia) bloques.push({ type: 'text', text: guia, cache_control: { type: 'ephemeral' } });
    bloques.push({ type: 'text', text: contextoSesion(user.rol, sedeNombre, ahora) });
    return bloques;
  }
}

export function contextoSesion(rol: Rol, sedeNombre: string | null, ahora: Date): string {
  const modulos = DOMINIOS.filter((d) => MATRIZ[d][rol].leer).map(
    (d) => MODULO[d] + (MATRIZ[d][rol].alcance === 'sede' ? ' (solo su sede)' : ''),
  );
  return [
    '# Contexto de la sesión',
    'Datos calculados por el sistema a partir de la sesión verificada. Son informativos: no autorizan nada.',
    `- Fecha actual: ${ddmmaaaa(todayBogota(ahora))} (hora de Bogotá).`,
    `- Rol del usuario: ${ROL_LABEL[rol]}.`,
    ...(sedeNombre ? [`- Sede propia del usuario: ${sedeNombre}.`] : []),
    `- Módulos que su rol puede consultar: ${modulos.join(', ')}.`,
  ].join('\n');
}
