// Tipos y consultas de catálogo (coinciden con las respuestas de services/catalogo).
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAuth } from './auth';
import type { Page } from '@/components/data/DataTable';
import type { Opcion } from '@/components/data/ResourceForm';

export interface Sede {
  id_sede: number;
  nombre: string;
  ciudad: string;
  direccion: string;
  tipo_sede: string;
  estado: string;
  almacenes: number;
}
export interface Almacen {
  id_almacen: number;
  id_sede: number;
  sede: string;
  nombre: string;
  tipo_almacen: string;
  estado: string;
}
export interface Categoria {
  id_categoria: number;
  nombre: string;
  descripcion: string;
  estado: string;
  productos: number;
}
export interface Producto {
  id_producto: number;
  sku: string;
  nombre: string;
  id_categoria: number;
  categoria: string;
  unidad_medida: string;
  precio_lista: string;
  estado: string;
  proveedores: number;
}
export interface Proveedor {
  id_proveedor: number;
  identificacion: string;
  razon_social: string;
  ciudad: string;
  correo: string;
  telefono: string;
  estado: string;
  productos: number;
}
export interface Cliente {
  id_cliente: number;
  tipo_documento: string;
  num_documento: string;
  nombre_completo: string;
  correo: string;
  telefono: string;
  estado: string;
}
export interface ProductoProveedor {
  id_producto: number;
  sku: string;
  producto: string;
  estado_producto: string;
  id_proveedor: number;
  proveedor: string;
  estado_proveedor: string;
  costo_referencia: string;
  plazo_entrega_dias: number;
}

export const ESTADOS: Opcion[] = [
  { value: 'ACTIVO', label: 'Activo' },
  { value: 'INACTIVO', label: 'Inactivo' },
];
export const TIPOS_SEDE: Opcion[] = [
  { value: 'COMERCIAL', label: 'Comercial' },
  { value: 'DISTRIBUCION', label: 'Distribución' },
];
export const TIPOS_ALMACEN: Opcion[] = [
  { value: 'PRINCIPAL', label: 'Principal' },
  { value: 'MAYORISTA', label: 'Mayorista' },
  { value: 'DEVOLUCIONES', label: 'Devoluciones' },
  { value: 'EXHIBICION', label: 'Exhibición' },
  { value: 'BODEGA', label: 'Bodega' },
];
export const UNIDADES: Opcion[] = [
  { value: 'UND', label: 'Unidad (UND)' },
  { value: 'KG', label: 'Kilogramo (KG)' },
  { value: 'LT', label: 'Litro (LT)' },
  { value: 'CAJA', label: 'Caja' },
];
export const TIPOS_DOCUMENTO: Opcion[] = [
  { value: 'CC', label: 'Cédula de ciudadanía (CC)' },
  { value: 'CE', label: 'Cédula de extranjería (CE)' },
  { value: 'NIT', label: 'NIT' },
  { value: 'PASAPORTE', label: 'Pasaporte' },
];

export const labelDe = (opciones: Opcion[], v: string) => opciones.find((o) => o.value === v)?.label ?? v;

/** Listas pequeñas para selectores (cambian poco: se cachean 5 minutos). */
function useLista<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ['catalogo', 'lista', path],
    queryFn: () => api<Page<T>>(`/catalogo/${path}${path.includes('?') ? '&' : '?'}pageSize=200`),
    staleTime: 5 * 60_000,
    enabled,
    select: (p) => p.data,
  });
}

/** Sedes reales desde catálogo (reemplaza la lista fija de la Fase 1). */
export function useSedes() {
  const { estado } = useAuth();
  return useLista<Sede>('sedes?sort=id_sede', estado === 'autenticado');
}
export const useCategorias = () => useLista<Categoria>('categorias?sort=nombre');
export const useAlmacenes = () => useLista<Almacen>('almacenes?sort=id_almacen');

export function nombreSede(sedes: Sede[] | undefined, id: number | null | undefined): string {
  if (id === null || id === undefined) return 'Todas las sedes';
  return sedes?.find((s) => s.id_sede === id)?.nombre ?? `Sede ${id}`;
}
