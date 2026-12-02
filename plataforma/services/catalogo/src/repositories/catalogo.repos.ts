// Repositorios de las 7 tablas de empresa-catalogo (columnas tomadas de db/01_catalogo_neon.sql).
import { query, type DbPool } from '@empresa/shared';
import { TableRepository } from './table';

export interface SedeRow extends Record<string, unknown> {
  id_sede: number;
  nombre: string;
  ciudad: string;
  direccion: string;
  tipo_sede: string;
  estado: string;
  almacenes: number;
}

export interface AlmacenRow extends Record<string, unknown> {
  id_almacen: number;
  id_sede: number;
  sede: string;
  nombre: string;
  tipo_almacen: string;
  estado: string;
}

export interface CategoriaRow extends Record<string, unknown> {
  id_categoria: number;
  nombre: string;
  descripcion: string;
  estado: string;
  productos: number;
}

export interface ProductoRow extends Record<string, unknown> {
  id_producto: number;
  sku: string;
  nombre: string;
  id_categoria: number;
  categoria: string;
  unidad_medida: string;
  precio_lista: string; // NUMERIC → string (nunca float)
  estado: string;
  proveedores: number;
}

export interface ProveedorRow extends Record<string, unknown> {
  id_proveedor: number;
  identificacion: string;
  razon_social: string;
  ciudad: string;
  correo: string;
  telefono: string;
  estado: string;
  productos: number;
}

export interface ClienteRow extends Record<string, unknown> {
  id_cliente: number;
  tipo_documento: string;
  num_documento: string;
  nombre_completo: string;
  correo: string;
  telefono: string;
  estado: string;
}

export interface ProductoProveedorRow extends Record<string, unknown> {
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

export function createRepositories(pool: DbPool) {
  const sedes = new TableRepository<SedeRow>(pool, {
    table: 'sedes',
    pk: 'id_sede',
    pkExpr: 's.id_sede',
    select: `s.id_sede, s.nombre, s.ciudad, s.direccion, s.tipo_sede, s.estado,
      (SELECT count(*)::int FROM almacenes a WHERE a.id_sede = s.id_sede) AS almacenes`,
    from: 'FROM sedes s',
    filters: { estado: 's.estado', tipo_sede: 's.tipo_sede', ciudad: 's.ciudad' },
    search: ['s.nombre', 's.ciudad', 's.direccion'],
    sort: {
      columns: {
        id_sede: 's.id_sede',
        nombre: 's.nombre',
        ciudad: 's.ciudad',
        tipo_sede: 's.tipo_sede',
        estado: 's.estado',
      },
      default: 'id_sede',
      tieBreaker: 's.id_sede ASC',
    },
    insertable: ['id_sede', 'nombre', 'ciudad', 'direccion', 'tipo_sede', 'estado'],
    updatable: ['nombre', 'ciudad', 'direccion', 'tipo_sede', 'estado'],
  });

  const almacenes = new TableRepository<AlmacenRow>(pool, {
    table: 'almacenes',
    pk: 'id_almacen',
    pkExpr: 'a.id_almacen',
    select: 'a.id_almacen, a.id_sede, s.nombre AS sede, a.nombre, a.tipo_almacen, a.estado',
    from: 'FROM almacenes a JOIN sedes s ON s.id_sede = a.id_sede',
    filters: { id_sede: 'a.id_sede', tipo_almacen: 'a.tipo_almacen', estado: 'a.estado' },
    search: ['a.nombre', 's.nombre'],
    sort: {
      columns: {
        id_almacen: 'a.id_almacen',
        nombre: 'a.nombre',
        id_sede: 'a.id_sede',
        tipo_almacen: 'a.tipo_almacen',
        estado: 'a.estado',
      },
      default: 'id_almacen',
      tieBreaker: 'a.id_almacen ASC',
    },
    insertable: ['id_sede', 'nombre', 'tipo_almacen', 'estado'],
    updatable: ['nombre', 'tipo_almacen', 'estado'],
  });

  const categorias = new TableRepository<CategoriaRow>(pool, {
    table: 'categorias',
    pk: 'id_categoria',
    pkExpr: 'c.id_categoria',
    select: `c.id_categoria, c.nombre, c.descripcion, c.estado,
      (SELECT count(*)::int FROM productos p WHERE p.id_categoria = c.id_categoria) AS productos`,
    from: 'FROM categorias c',
    filters: { estado: 'c.estado' },
    search: ['c.nombre', 'c.descripcion'],
    sort: {
      columns: { id_categoria: 'c.id_categoria', nombre: 'c.nombre', estado: 'c.estado' },
      default: 'nombre',
      tieBreaker: 'c.id_categoria ASC',
    },
    insertable: ['nombre', 'descripcion', 'estado'],
    updatable: ['nombre', 'descripcion', 'estado'],
  });

  const productos = new TableRepository<ProductoRow>(pool, {
    table: 'productos',
    pk: 'id_producto',
    pkExpr: 'p.id_producto',
    select: `p.id_producto, p.sku, p.nombre, p.id_categoria, c.nombre AS categoria, p.unidad_medida,
      p.precio_lista, p.estado,
      (SELECT count(*)::int FROM producto_proveedor pp WHERE pp.id_producto = p.id_producto) AS proveedores`,
    from: 'FROM productos p JOIN categorias c ON c.id_categoria = p.id_categoria',
    filters: { id_categoria: 'p.id_categoria', estado: 'p.estado', unidad_medida: 'p.unidad_medida' },
    search: ['p.sku', 'p.nombre'],
    sort: {
      columns: {
        id_producto: 'p.id_producto',
        sku: 'p.sku',
        nombre: 'p.nombre',
        categoria: 'c.nombre',
        precio_lista: 'p.precio_lista',
        estado: 'p.estado',
      },
      default: 'id_producto',
      tieBreaker: 'p.id_producto ASC',
    },
    insertable: ['sku', 'nombre', 'id_categoria', 'unidad_medida', 'precio_lista', 'estado'],
    updatable: ['nombre', 'id_categoria', 'unidad_medida', 'precio_lista', 'estado'],
  });

  const proveedores = new TableRepository<ProveedorRow>(pool, {
    table: 'proveedores',
    pk: 'id_proveedor',
    pkExpr: 'v.id_proveedor',
    select: `v.id_proveedor, v.identificacion, v.razon_social, v.ciudad, v.correo, v.telefono, v.estado,
      (SELECT count(*)::int FROM producto_proveedor pp WHERE pp.id_proveedor = v.id_proveedor) AS productos`,
    from: 'FROM proveedores v',
    filters: { estado: 'v.estado', ciudad: 'v.ciudad' },
    search: ['v.razon_social', 'v.identificacion', 'v.correo'],
    sort: {
      columns: {
        id_proveedor: 'v.id_proveedor',
        razon_social: 'v.razon_social',
        ciudad: 'v.ciudad',
        estado: 'v.estado',
      },
      default: 'id_proveedor',
      tieBreaker: 'v.id_proveedor ASC',
    },
    insertable: ['identificacion', 'razon_social', 'ciudad', 'correo', 'telefono', 'estado'],
    updatable: ['razon_social', 'ciudad', 'correo', 'telefono', 'estado'],
  });

  const clientes = new TableRepository<ClienteRow>(pool, {
    table: 'clientes',
    pk: 'id_cliente',
    pkExpr: 'k.id_cliente',
    select:
      'k.id_cliente, k.tipo_documento, k.num_documento, k.nombre_completo, k.correo, k.telefono, k.estado',
    from: 'FROM clientes k',
    filters: { estado: 'k.estado', tipo_documento: 'k.tipo_documento' },
    search: ['k.nombre_completo', 'k.num_documento', 'k.correo'],
    sort: {
      columns: {
        id_cliente: 'k.id_cliente',
        nombre_completo: 'k.nombre_completo',
        num_documento: 'k.num_documento',
        estado: 'k.estado',
      },
      default: 'id_cliente',
      tieBreaker: 'k.id_cliente ASC',
    },
    insertable: ['tipo_documento', 'num_documento', 'nombre_completo', 'correo', 'telefono', 'estado'],
    updatable: ['nombre_completo', 'correo', 'telefono', 'estado'],
  });

  return {
    sedes,
    almacenes,
    categorias,
    productos,
    proveedores,
    clientes,
    productoProveedor: new ProductoProveedorRepository(pool),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;

const PP_SELECT = `SELECT pp.id_producto, p.sku, p.nombre AS producto, p.estado AS estado_producto,
  pp.id_proveedor, v.razon_social AS proveedor, v.estado AS estado_proveedor,
  pp.costo_referencia, pp.plazo_entrega_dias
  FROM producto_proveedor pp
  JOIN productos p ON p.id_producto = pp.id_producto
  JOIN proveedores v ON v.id_proveedor = pp.id_proveedor`;

/** Relación producto-proveedor (PK compuesta, sin columna de estado: no se borra, solo se edita). */
export class ProductoProveedorRepository {
  constructor(private readonly pool: DbPool) {}

  async byProducto(idProducto: number) {
    const r = await query<ProductoProveedorRow>(
      this.pool,
      `${PP_SELECT} WHERE pp.id_producto = $1 ORDER BY pp.costo_referencia, pp.id_proveedor`,
      [idProducto],
    );
    return r.rows;
  }

  async byProveedor(idProveedor: number) {
    const r = await query<ProductoProveedorRow>(
      this.pool,
      `${PP_SELECT} WHERE pp.id_proveedor = $1 ORDER BY pp.id_producto`,
      [idProveedor],
    );
    return r.rows;
  }

  async find(idProducto: number, idProveedor: number) {
    const r = await query<ProductoProveedorRow>(
      this.pool,
      `${PP_SELECT} WHERE pp.id_producto = $1 AND pp.id_proveedor = $2`,
      [idProducto, idProveedor],
    );
    return r.rows[0] ?? null;
  }

  /** Costos de referencia de un proveedor para varios productos (lo usa compras). */
  async costos(idProveedor: number, ids: number[]) {
    const r = await query<ProductoProveedorRow>(
      this.pool,
      `${PP_SELECT} WHERE pp.id_proveedor = $1 AND pp.id_producto = ANY($2::int[]) ORDER BY pp.id_producto`,
      [idProveedor, ids],
    );
    return r.rows;
  }

  async insert(d: {
    id_producto: number;
    id_proveedor: number;
    costo_referencia: string;
    plazo_entrega_dias: number;
  }) {
    await query(
      this.pool,
      `INSERT INTO producto_proveedor (id_producto, id_proveedor, costo_referencia, plazo_entrega_dias)
       VALUES ($1, $2, $3, $4)`,
      [d.id_producto, d.id_proveedor, d.costo_referencia, d.plazo_entrega_dias],
    );
  }

  async update(
    idProducto: number,
    idProveedor: number,
    d: { costo_referencia?: string; plazo_entrega_dias?: number },
  ) {
    const r = await query(
      this.pool,
      `UPDATE producto_proveedor SET
         costo_referencia = COALESCE($3, costo_referencia),
         plazo_entrega_dias = COALESCE($4, plazo_entrega_dias)
       WHERE id_producto = $1 AND id_proveedor = $2`,
      [idProducto, idProveedor, d.costo_referencia ?? null, d.plazo_entrega_dias ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
