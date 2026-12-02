// Módulos de navegación derivados de la matriz de permisos compartida (misma fuente que el gateway).
import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  Package,
  ShieldCheck,
  ShoppingCart,
  Truck,
  UserCircle,
  type LucideIcon,
} from 'lucide-react';
import { puede, type Dominio, type Rol } from '@empresa/shared/permissions';

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  /** Dominio que debe poder leer el rol; null = todos los autenticados. */
  dominio: Dominio | null;
  /** Roles adicionales exigidos (más fino que la matriz). */
  soloRoles?: Rol[];
  grupo: 'general' | 'operacion' | 'analisis' | 'sistema';
  descripcion: string;
  hijos?: { label: string; path: string }[];
}

export const NAV: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Inicio',
    path: '/',
    icon: LayoutDashboard,
    dominio: null,
    grupo: 'general',
    descripcion: 'Indicadores clave del último periodo con datos.',
  },
  {
    id: 'catalogo',
    label: 'Catálogo',
    path: '/catalogo',
    icon: Package,
    dominio: 'catalogo',
    grupo: 'operacion',
    descripcion: 'Productos, categorías, proveedores, clientes, sedes y almacenes.',
    hijos: [
      { label: 'Productos', path: '/catalogo/productos' },
      { label: 'Categorías', path: '/catalogo/categorias' },
      { label: 'Proveedores', path: '/catalogo/proveedores' },
      { label: 'Clientes', path: '/catalogo/clientes' },
      { label: 'Sedes y almacenes', path: '/catalogo/sedes' },
    ],
  },
  {
    id: 'inventario',
    label: 'Inventario',
    path: '/inventario',
    icon: Boxes,
    dominio: 'inventarios',
    grupo: 'operacion',
    descripcion: 'Existencias por sede y almacén, alertas, ajustes y transferencias.',
    hijos: [
      { label: 'Existencias', path: '/inventario/existencias' },
      { label: 'Transferencias', path: '/inventario/transferencias' },
    ],
  },
  {
    id: 'compras',
    label: 'Compras',
    path: '/compras',
    icon: Truck,
    dominio: 'compras',
    grupo: 'operacion',
    descripcion: 'Órdenes de compra, recepciones y compras pendientes.',
    hijos: [
      { label: 'Órdenes de compra', path: '/compras/ordenes' },
      { label: 'Compras pendientes', path: '/compras/pendientes' },
    ],
  },
  {
    id: 'ventas',
    label: 'Ventas',
    path: '/ventas',
    icon: ShoppingCart,
    dominio: 'ventas',
    grupo: 'operacion',
    descripcion: 'Pedidos, pagos, saldos y devoluciones.',
    hijos: [
      { label: 'Pedidos', path: '/ventas/pedidos' },
      { label: 'Devoluciones', path: '/ventas/devoluciones' },
    ],
  },
  {
    id: 'reportes',
    label: 'Reportes',
    path: '/reportes',
    icon: BarChart3,
    dominio: 'reportes',
    grupo: 'analisis',
    descripcion: 'Las 10 vistas corporativas y el laboratorio SQL.',
    hijos: [
      { label: 'Vistas corporativas', path: '/reportes/vistas' },
      { label: 'Laboratorio SQL', path: '/reportes/laboratorio' },
    ],
  },
  {
    id: 'administracion',
    label: 'Administración',
    path: '/administracion',
    icon: ShieldCheck,
    dominio: 'identidad',
    grupo: 'sistema',
    descripcion: 'Usuarios, empleados y auditoría de accesos.',
    hijos: [
      { label: 'Usuarios', path: '/administracion/usuarios' },
      { label: 'Empleados', path: '/administracion/empleados' },
      { label: 'Auditoría', path: '/administracion/auditoria' },
    ],
  },
  {
    id: 'perfil',
    label: 'Mi perfil',
    path: '/perfil',
    icon: UserCircle,
    dominio: null,
    grupo: 'sistema',
    descripcion: 'Contraseña y preferencias.',
  },
];

export function navPara(rol: Rol): NavItem[] {
  return NAV.filter(
    (n) =>
      (n.dominio === null || puede(rol, n.dominio, 'leer')) && (!n.soloRoles || n.soloRoles.includes(rol)),
  );
}

export function puedeVer(rol: Rol, path: string): boolean {
  const item = [...NAV]
    .sort((a, b) => b.path.length - a.path.length)
    .find((n) => (n.path === '/' ? path === '/' : path === n.path || path.startsWith(n.path + '/')));
  if (!item) return true; // rutas no listadas: 404 lo resuelve el router
  return navPara(rol).some((n) => n.id === item.id);
}

export const ROL_LABEL: Record<Rol, string> = {
  ADMINISTRADOR: 'Administrador',
  GERENCIA: 'Gerencia',
  INVENTARIO: 'Inventario',
  COMPRAS: 'Compras',
  VENDEDOR: 'Vendedor',
  AUDITOR: 'Auditor',
};
