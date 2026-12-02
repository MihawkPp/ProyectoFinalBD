// Reglas de catálogo. Sin borrados físicos: dar de baja = estado INACTIVO.
// Las restricciones de la base (UNIQUE, FK, CHECK) se traducen a 409/422 en el manejador de errores.
import { notFound, pageOf, unprocessable, type Page } from '@empresa/shared';
import type { ListFilter, TableRepository } from '../repositories/table';
import type { ProductoProveedorRow, Repositories } from '../repositories/catalogo.repos';

const NOMBRES: Record<string, string> = {
  sedes: 'La sede',
  almacenes: 'El almacén',
  categorias: 'La categoría',
  productos: 'El producto',
  proveedores: 'El proveedor',
  clientes: 'El cliente',
};

export type Entidad = 'sedes' | 'almacenes' | 'categorias' | 'productos' | 'proveedores' | 'clientes';

export class CatalogoService {
  constructor(private readonly repos: Repositories) {}

  private repo(e: Entidad): TableRepository<Record<string, unknown>> {
    return this.repos[e] as unknown as TableRepository<Record<string, unknown>>;
  }

  async list(e: Entidad, f: ListFilter): Promise<Page<Record<string, unknown>>> {
    const { rows, total } = await this.repo(e).list(f);
    return pageOf(rows, total, f);
  }

  async get(e: Entidad, id: number) {
    const row = await this.repo(e).findById(id);
    if (!row) throw notFound(`${NOMBRES[e]} no existe.`);
    return row;
  }

  async create(e: Entidad, data: Record<string, unknown>) {
    const id = await this.repo(e).insert(data);
    return this.get(e, id);
  }

  async update(e: Entidad, id: number, data: Record<string, unknown>) {
    const ok = await this.repo(e).update(id, data);
    if (!ok) throw notFound(`${NOMBRES[e]} no existe.`);
    return this.get(e, id);
  }

  // ---------- detalle enriquecido ----------
  async producto(id: number) {
    const p = await this.get('productos', id);
    return { ...p, proveedores_detalle: await this.repos.productoProveedor.byProducto(id) };
  }

  async proveedor(id: number) {
    const v = await this.get('proveedores', id);
    return { ...v, productos_detalle: await this.repos.productoProveedor.byProveedor(id) };
  }

  async sede(id: number) {
    const s = await this.get('sedes', id);
    return { ...s, almacenes_detalle: await this.repos.almacenes.all({ id_sede: id }) };
  }

  // ---------- producto_proveedor ----------
  async createProductoProveedor(d: {
    id_producto: number;
    id_proveedor: number;
    costo_referencia: string;
    plazo_entrega_dias: number;
  }): Promise<ProductoProveedorRow> {
    // Mensajes claros antes de que la FK responda de forma genérica.
    const [p, v] = await Promise.all([
      this.repos.productos.findById(d.id_producto),
      this.repos.proveedores.findById(d.id_proveedor),
    ]);
    const errores = [
      ...(p ? [] : [{ campo: 'id_producto', mensaje: 'El producto no existe.' }]),
      ...(v ? [] : [{ campo: 'id_proveedor', mensaje: 'El proveedor no existe.' }]),
    ];
    if (errores.length) throw unprocessable('Referencia inexistente.', errores);
    await this.repos.productoProveedor.insert(d);
    return (await this.repos.productoProveedor.find(d.id_producto, d.id_proveedor))!;
  }

  async updateProductoProveedor(
    idProducto: number,
    idProveedor: number,
    d: { costo_referencia?: string; plazo_entrega_dias?: number },
  ) {
    const ok = await this.repos.productoProveedor.update(idProducto, idProveedor, d);
    if (!ok) throw notFound('Ese proveedor no está asociado al producto.');
    return (await this.repos.productoProveedor.find(idProducto, idProveedor))!;
  }
}
