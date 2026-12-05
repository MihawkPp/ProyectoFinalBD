// Instrucciones del sistema (systemInstruction de Gemini), en un solo texto con 3 partes en este orden:
//  1. estática (instrucciones + general.md): idéntica para todos los usuarios;
//  2. estática por rol (rol_<ROL>.md); se omite si el rol no tiene archivo;
//  3. dinámica, construida desde el token verificado: fecha, rol y sede propia. Es solo informativa:
//     los permisos los aplican el ejecutor de herramientas y los servicios, nunca el prompt.
// Lo estático va primero para que Gemini reutilice el prefijo con su caché implícita.
// El contexto de la sesión va SIEMPRE aquí y nunca como mensaje del historial: así el usuario no puede imitarlo.
import { DOMINIOS, MATRIZ, todayBogota, type AuthUser, type Dominio, type Rol } from '@empresa/shared';
import type { Recursos } from '../recursos';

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

const SEPARADOR = '\n\n---\n\n';
const ddmmaaaa = (iso: string) => iso.split('-').reverse().join('/');

export class ConstructorPrompt {
  private readonly estatico: string;

  constructor(private readonly r: Recursos) {
    this.estatico = `${r.system}${SEPARADOR}# Base de conocimiento\n\n${r.general}`;
  }

  sistema(user: Pick<AuthUser, 'rol'>, sedeNombre: string | null, ahora: Date): string {
    const guia = this.r.porRol[user.rol];
    return [this.estatico, ...(guia ? [guia] : []), contextoSesion(user.rol, sedeNombre, ahora)].join(
      SEPARADOR,
    );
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
