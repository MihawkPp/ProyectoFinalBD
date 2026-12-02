// Matriz de permisos de la aplicación (refleja la de la base de datos).
// Módulo puro: lo usan el gateway, los servicios y la web.

export const ROLES = ['ADMINISTRADOR', 'GERENCIA', 'INVENTARIO', 'COMPRAS', 'VENDEDOR', 'AUDITOR'] as const;
export type Rol = (typeof ROLES)[number];

export const DOMINIOS = ['catalogo', 'identidad', 'inventarios', 'compras', 'ventas', 'reportes'] as const;
export type Dominio = (typeof DOMINIOS)[number];

export type Alcance = 'global' | 'sede';
export interface Permiso {
  leer: boolean;
  escribir: boolean;
  alcance: Alcance;
}

const R = (alcance: Alcance = 'global'): Permiso => ({ leer: true, escribir: false, alcance });
const RW = (alcance: Alcance = 'global'): Permiso => ({ leer: true, escribir: true, alcance });
const NONE: Permiso = { leer: false, escribir: false, alcance: 'global' };

export const MATRIZ: Record<Dominio, Record<Rol, Permiso>> = {
  catalogo: {
    ADMINISTRADOR: RW(),
    GERENCIA: R(),
    INVENTARIO: R(),
    COMPRAS: R(),
    VENDEDOR: R(),
    AUDITOR: R(),
  },
  identidad: {
    ADMINISTRADOR: RW(),
    GERENCIA: R(),
    INVENTARIO: NONE,
    COMPRAS: NONE,
    VENDEDOR: NONE,
    AUDITOR: R(),
  },
  inventarios: {
    ADMINISTRADOR: RW(),
    GERENCIA: R(),
    INVENTARIO: RW('sede'),
    COMPRAS: NONE,
    VENDEDOR: NONE,
    AUDITOR: R(),
  },
  compras: {
    ADMINISTRADOR: RW(),
    GERENCIA: R(),
    INVENTARIO: NONE,
    COMPRAS: RW(),
    VENDEDOR: NONE,
    AUDITOR: R(),
  },
  ventas: {
    ADMINISTRADOR: RW(),
    GERENCIA: R(),
    INVENTARIO: NONE,
    COMPRAS: NONE,
    VENDEDOR: RW('sede'),
    AUDITOR: R(),
  },
  reportes: {
    ADMINISTRADOR: R(),
    GERENCIA: R(),
    INVENTARIO: NONE,
    COMPRAS: NONE,
    VENDEDOR: NONE,
    AUDITOR: R(),
  },
};

export function puede(rol: Rol, dominio: Dominio, accion: 'leer' | 'escribir'): boolean {
  return MATRIZ[dominio][rol][accion];
}

export function rolesCon(dominio: Dominio, accion: 'leer' | 'escribir'): Rol[] {
  return ROLES.filter((r) => MATRIZ[dominio][r][accion]);
}

/** Roles cuyo alcance es toda la empresa (ven el selector de sede). */
export function esAlcanceGlobal(rol: Rol): boolean {
  return rol === 'ADMINISTRADOR' || rol === 'GERENCIA' || rol === 'AUDITOR';
}

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor);
}
