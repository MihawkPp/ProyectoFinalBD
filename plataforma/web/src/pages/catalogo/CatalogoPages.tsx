// Pantallas de catálogo: productos, categorías, proveedores, clientes, sedes y almacenes.
import { useMemo } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { formatCOP, formatNumber } from '@empresa/shared/format';
import { StatusBadge } from '@/components/ui/primitives';
import { ResourcePage, type ResourceConfig } from '@/components/data/ResourcePage';
import { cn } from '@/lib/utils';
import {
  ESTADOS,
  TIPOS_ALMACEN,
  TIPOS_DOCUMENTO,
  TIPOS_SEDE,
  UNIDADES,
  labelDe,
  useCategorias,
  useSedes,
  type Almacen,
  type Categoria,
  type Cliente,
  type Producto,
  type ProductoProveedor,
  type Proveedor,
  type Sede,
} from '@/lib/catalogo';
import { RelacionProveedores } from './RelacionProveedores';

const estadoCol = {
  id: 'estado',
  header: 'Estado',
  sortKey: 'estado',
  cell: ({ row }: { row: { original: { estado: string } } }) => <StatusBadge estado={row.original.estado} />,
};
const telefonoRe = { re: /^[0-9+() -]+$/, mensaje: 'Solo números, espacios, +, ( ) y -' };

function Mono({ children }: { children: string }) {
  return <span className="font-mono text-[12.5px] text-fg-muted">{children}</span>;
}

// ---------------------------------------------------------------- productos
function ProductosPage() {
  const categorias = useCategorias();
  const opcCat = useMemo(
    () => (categorias.data ?? []).map((c) => ({ value: String(c.id_categoria), label: c.nombre })),
    [categorias.data],
  );
  const config: ResourceConfig<Producto & { proveedores_detalle?: ProductoProveedor[] }> = {
    id: 'productos',
    dominio: 'catalogo',
    endpoint: '/catalogo/productos',
    titulo: 'Productos',
    descripcion:
      'Catálogo de productos con precio de lista y proveedores. Los productos inactivos no se pueden vender.',
    singular: 'Producto',
    rowKey: (r) => r.id_producto,
    nombre: (r) => r.nombre,
    subtitulo: (r) => `${r.sku} · ${r.categoria}`,
    buscar: 'Buscar por SKU o nombre',
    columns: [
      {
        id: 'sku',
        header: 'SKU',
        sortKey: 'sku',
        cell: ({ row }) => <Mono>{row.original.sku}</Mono>,
        enableHiding: false,
      },
      {
        id: 'nombre',
        header: 'Nombre',
        sortKey: 'nombre',
        cell: ({ row }) => <span className="font-medium">{row.original.nombre}</span>,
        enableHiding: false,
      },
      {
        id: 'categoria',
        header: 'Categoría',
        sortKey: 'categoria',
        cell: ({ row }) => row.original.categoria,
      },
      { id: 'unidad', header: 'Unidad', cell: ({ row }) => row.original.unidad_medida },
      {
        id: 'precio',
        header: 'Precio de lista',
        sortKey: 'precio_lista',
        align: 'right',
        cell: ({ row }) => formatCOP(row.original.precio_lista),
      },
      {
        id: 'proveedores',
        header: 'Proveedores',
        align: 'right',
        hidden: true,
        cell: ({ row }) => row.original.proveedores,
      },
      estadoCol,
    ],
    filtros: [
      { name: 'id_categoria', label: 'Categoría', options: opcCat },
      { name: 'estado', label: 'Estado', options: ESTADOS },
      { name: 'unidad_medida', label: 'Unidad', options: UNIDADES },
    ],
    fields: [
      {
        name: 'sku',
        label: 'SKU',
        soloAlCrear: true,
        min: 3,
        max: 50,
        uppercase: true,
        pattern: { re: /^[A-Za-z0-9][A-Za-z0-9-]*$/, mensaje: 'Letras, números y guiones' },
        ayuda: 'No se puede cambiar después.',
      },
      { name: 'nombre', label: 'Nombre', min: 3, max: 120 },
      { name: 'id_categoria', label: 'Categoría', type: 'select', options: opcCat },
      { name: 'unidad_medida', label: 'Unidad de medida', type: 'select', options: UNIDADES },
      {
        name: 'precio_lista',
        label: 'Precio de lista (COP)',
        type: 'money',
        min: 1,
        placeholder: '0.00',
        ayuda: 'Se copia al pedido al venderse; cambiarlo no altera pedidos anteriores.',
      },
    ],
    toForm: (r) => ({
      nombre: r.nombre,
      id_categoria: String(r.id_categoria),
      unidad_medida: r.unidad_medida,
      precio_lista: r.precio_lista,
    }),
    detalle: [
      { label: 'SKU', value: (r) => <Mono>{r.sku}</Mono> },
      { label: 'Categoría', value: (r) => r.categoria },
      { label: 'Unidad', value: (r) => labelDe(UNIDADES, r.unidad_medida) },
      {
        label: 'Precio de lista',
        value: (r) => <span className="font-medium tabular-nums">{formatCOP(r.precio_lista)}</span>,
      },
    ],
    extra: (r, escribir) => (
      <RelacionProveedores
        lado="producto"
        id={r.id_producto}
        filas={r.proveedores_detalle ?? []}
        escribir={escribir}
      />
    ),
  };
  return <ResourcePage config={config} />;
}

// ---------------------------------------------------------------- categorías
const categoriasConfig: ResourceConfig<Categoria> = {
  id: 'categorias',
  dominio: 'catalogo',
  endpoint: '/catalogo/categorias',
  titulo: 'Categorías',
  descripcion: 'Agrupan los productos para filtros, reportes y alertas.',
  singular: 'Categoría',
  rowKey: (r) => r.id_categoria,
  nombre: (r) => r.nombre,
  buscar: 'Buscar categoría',
  defaultSort: 'nombre',
  columns: [
    {
      id: 'nombre',
      header: 'Nombre',
      sortKey: 'nombre',
      cell: ({ row }) => <span className="font-medium">{row.original.nombre}</span>,
      enableHiding: false,
    },
    {
      id: 'descripcion',
      header: 'Descripción',
      cell: ({ row }) => <span className="text-fg-muted">{row.original.descripcion}</span>,
    },
    {
      id: 'productos',
      header: 'Productos',
      align: 'right',
      cell: ({ row }) => formatNumber(row.original.productos),
    },
    estadoCol,
  ],
  filtros: [{ name: 'estado', label: 'Estado', options: ESTADOS }],
  fields: [
    { name: 'nombre', label: 'Nombre', min: 3, max: 100 },
    { name: 'descripcion', label: 'Descripción', type: 'textarea', min: 3, max: 255 },
  ],
  detalle: [
    { label: 'Descripción', value: (r) => r.descripcion },
    { label: 'Productos', value: (r) => formatNumber(r.productos) },
  ],
};

// ---------------------------------------------------------------- proveedores
const proveedoresConfig: ResourceConfig<Proveedor & { productos_detalle?: ProductoProveedor[] }> = {
  id: 'proveedores',
  dominio: 'catalogo',
  endpoint: '/catalogo/proveedores',
  titulo: 'Proveedores',
  descripcion: 'Proveedores y los productos que suministran, con costo de referencia y plazo de entrega.',
  singular: 'Proveedor',
  rowKey: (r) => r.id_proveedor,
  nombre: (r) => r.razon_social,
  subtitulo: (r) => `${r.identificacion} · ${r.ciudad}`,
  buscar: 'Buscar por razón social, NIT o correo',
  columns: [
    {
      id: 'identificacion',
      header: 'Identificación',
      cell: ({ row }) => <Mono>{row.original.identificacion}</Mono>,
    },
    {
      id: 'razon_social',
      header: 'Razón social',
      sortKey: 'razon_social',
      cell: ({ row }) => <span className="font-medium">{row.original.razon_social}</span>,
      enableHiding: false,
    },
    { id: 'ciudad', header: 'Ciudad', sortKey: 'ciudad', cell: ({ row }) => row.original.ciudad },
    { id: 'correo', header: 'Correo', cell: ({ row }) => row.original.correo },
    { id: 'telefono', header: 'Teléfono', hidden: true, cell: ({ row }) => row.original.telefono },
    { id: 'productos', header: 'Productos', align: 'right', cell: ({ row }) => row.original.productos },
    estadoCol,
  ],
  filtros: [{ name: 'estado', label: 'Estado', options: ESTADOS }],
  fields: [
    { name: 'identificacion', label: 'Identificación (NIT)', soloAlCrear: true, min: 3, max: 20 },
    { name: 'razon_social', label: 'Razón social', min: 3, max: 150 },
    { name: 'ciudad', label: 'Ciudad', min: 2, max: 100 },
    { name: 'correo', label: 'Correo', type: 'email', max: 120 },
    { name: 'telefono', label: 'Teléfono', type: 'tel', min: 7, max: 30, pattern: telefonoRe },
  ],
  detalle: [
    { label: 'Identificación', value: (r) => <Mono>{r.identificacion}</Mono> },
    { label: 'Ciudad', value: (r) => r.ciudad },
    {
      label: 'Correo',
      value: (r) => (
        <a className="text-accent hover:underline" href={`mailto:${r.correo}`}>
          {r.correo}
        </a>
      ),
    },
    { label: 'Teléfono', value: (r) => r.telefono },
  ],
  extra: (r, escribir) => (
    <RelacionProveedores
      lado="proveedor"
      id={r.id_proveedor}
      filas={r.productos_detalle ?? []}
      escribir={escribir}
    />
  ),
};

// ---------------------------------------------------------------- clientes
const clientesConfig: ResourceConfig<Cliente> = {
  id: 'clientes',
  dominio: 'catalogo',
  endpoint: '/catalogo/clientes',
  titulo: 'Clientes',
  descripcion: 'Clientes para los pedidos de venta. Solo los clientes activos pueden recibir pedidos nuevos.',
  singular: 'Cliente',
  rowKey: (r) => r.id_cliente,
  nombre: (r) => r.nombre_completo,
  subtitulo: (r) => `${r.tipo_documento} ${r.num_documento}`,
  buscar: 'Buscar por nombre, documento o correo',
  columns: [
    {
      id: 'documento',
      header: 'Documento',
      sortKey: 'num_documento',
      cell: ({ row }) => <Mono>{`${row.original.tipo_documento} ${row.original.num_documento}`}</Mono>,
    },
    {
      id: 'nombre',
      header: 'Nombre',
      sortKey: 'nombre_completo',
      cell: ({ row }) => <span className="font-medium">{row.original.nombre_completo}</span>,
      enableHiding: false,
    },
    { id: 'correo', header: 'Correo', cell: ({ row }) => row.original.correo },
    { id: 'telefono', header: 'Teléfono', cell: ({ row }) => row.original.telefono },
    estadoCol,
  ],
  filtros: [
    { name: 'tipo_documento', label: 'Tipo de documento', options: TIPOS_DOCUMENTO },
    { name: 'estado', label: 'Estado', options: ESTADOS },
  ],
  fields: [
    {
      name: 'tipo_documento',
      label: 'Tipo de documento',
      type: 'select',
      options: TIPOS_DOCUMENTO,
      soloAlCrear: true,
    },
    {
      name: 'num_documento',
      label: 'Número de documento',
      soloAlCrear: true,
      min: 4,
      max: 20,
      pattern: { re: /^[A-Za-z0-9-]+$/, mensaje: 'Letras, números y guiones' },
    },
    { name: 'nombre_completo', label: 'Nombre completo', min: 3, max: 150 },
    { name: 'correo', label: 'Correo', type: 'email', max: 120 },
    { name: 'telefono', label: 'Teléfono', type: 'tel', min: 7, max: 30, pattern: telefonoRe },
  ],
  detalle: [
    { label: 'Documento', value: (r) => `${labelDe(TIPOS_DOCUMENTO, r.tipo_documento)} ${r.num_documento}` },
    {
      label: 'Correo',
      value: (r) => (
        <a className="text-accent hover:underline" href={`mailto:${r.correo}`}>
          {r.correo}
        </a>
      ),
    },
    { label: 'Teléfono', value: (r) => r.telefono },
  ],
};

// ---------------------------------------------------------------- sedes y almacenes
function PestanasSedes() {
  const clase = ({ isActive }: { isActive: boolean }) =>
    cn(
      'rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
      isActive ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg',
    );
  return (
    <nav aria-label="Sedes y almacenes" className="inline-flex gap-1 rounded-lg bg-surface-2 p-1">
      <NavLink to="/catalogo/sedes" className={clase}>
        Sedes
      </NavLink>
      <NavLink to="/catalogo/almacenes" className={clase}>
        Almacenes
      </NavLink>
    </nav>
  );
}

const sedesConfig: ResourceConfig<Sede & { almacenes_detalle?: Almacen[] }> = {
  id: 'sedes',
  dominio: 'catalogo',
  endpoint: '/catalogo/sedes',
  titulo: 'Sedes y almacenes',
  descripcion: 'Sedes comerciales y de distribución. El inventario y las ventas se organizan por sede.',
  singular: 'Sede',
  rowKey: (r) => r.id_sede,
  nombre: (r) => r.nombre,
  subtitulo: (r) => `${r.ciudad} · ${labelDe(TIPOS_SEDE, r.tipo_sede)}`,
  buscar: 'Buscar sede o ciudad',
  arriba: <PestanasSedes />,
  columns: [
    {
      id: 'id',
      header: 'Código',
      sortKey: 'id_sede',
      cell: ({ row }) => <Mono>{String(row.original.id_sede)}</Mono>,
    },
    {
      id: 'nombre',
      header: 'Nombre',
      sortKey: 'nombre',
      cell: ({ row }) => <span className="font-medium">{row.original.nombre}</span>,
      enableHiding: false,
    },
    { id: 'ciudad', header: 'Ciudad', sortKey: 'ciudad', cell: ({ row }) => row.original.ciudad },
    { id: 'direccion', header: 'Dirección', hidden: true, cell: ({ row }) => row.original.direccion },
    {
      id: 'tipo',
      header: 'Tipo',
      sortKey: 'tipo_sede',
      cell: ({ row }) => labelDe(TIPOS_SEDE, row.original.tipo_sede),
    },
    { id: 'almacenes', header: 'Almacenes', align: 'right', cell: ({ row }) => row.original.almacenes },
    estadoCol,
  ],
  filtros: [
    { name: 'tipo_sede', label: 'Tipo', options: TIPOS_SEDE },
    { name: 'estado', label: 'Estado', options: ESTADOS },
  ],
  fields: [
    {
      name: 'id_sede',
      label: 'Código de sede',
      type: 'int',
      min: 1,
      max: 32767,
      soloAlCrear: true,
      ayuda: 'Número único; no se puede cambiar.',
    },
    { name: 'nombre', label: 'Nombre', min: 3, max: 100 },
    { name: 'ciudad', label: 'Ciudad', min: 2, max: 100 },
    { name: 'tipo_sede', label: 'Tipo de sede', type: 'select', options: TIPOS_SEDE },
    { name: 'direccion', label: 'Dirección', min: 3, max: 200 },
  ],
  detalle: [
    { label: 'Código', value: (r) => <Mono>{String(r.id_sede)}</Mono> },
    { label: 'Ciudad', value: (r) => r.ciudad },
    { label: 'Dirección', value: (r) => r.direccion },
    { label: 'Tipo', value: (r) => labelDe(TIPOS_SEDE, r.tipo_sede) },
  ],
  extra: (r) => (
    <section>
      <h3 className="mb-2 text-sm font-semibold">
        Almacenes <span className="font-normal text-fg-muted">({r.almacenes_detalle?.length ?? 0})</span>
      </h3>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {(r.almacenes_detalle ?? []).map((a) => (
          <li key={a.id_almacen} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <div>
              <p className="font-medium">{a.nombre}</p>
              <p className="text-[12.5px] text-fg-muted">{labelDe(TIPOS_ALMACEN, a.tipo_almacen)}</p>
            </div>
            <StatusBadge estado={a.estado} />
          </li>
        ))}
      </ul>
    </section>
  ),
};

function AlmacenesPage() {
  const sedes = useSedes();
  const opcSedes = useMemo(
    () => (sedes.data ?? []).map((s) => ({ value: String(s.id_sede), label: s.nombre })),
    [sedes.data],
  );
  const config: ResourceConfig<Almacen> = {
    id: 'almacenes',
    dominio: 'catalogo',
    endpoint: '/catalogo/almacenes',
    titulo: 'Sedes y almacenes',
    descripcion:
      'Cada almacén pertenece a una sede. El almacén de tipo Devoluciones recibe la mercancía averiada.',
    singular: 'Almacén',
    rowKey: (r) => r.id_almacen,
    nombre: (r) => r.nombre,
    subtitulo: (r) => `${r.sede} · ${labelDe(TIPOS_ALMACEN, r.tipo_almacen)}`,
    buscar: 'Buscar almacén o sede',
    arriba: <PestanasSedes />,
    columns: [
      {
        id: 'id',
        header: 'Código',
        sortKey: 'id_almacen',
        cell: ({ row }) => <Mono>{String(row.original.id_almacen)}</Mono>,
      },
      {
        id: 'nombre',
        header: 'Nombre',
        sortKey: 'nombre',
        cell: ({ row }) => <span className="font-medium">{row.original.nombre}</span>,
        enableHiding: false,
      },
      { id: 'sede', header: 'Sede', sortKey: 'id_sede', cell: ({ row }) => row.original.sede },
      {
        id: 'tipo',
        header: 'Tipo',
        sortKey: 'tipo_almacen',
        cell: ({ row }) => labelDe(TIPOS_ALMACEN, row.original.tipo_almacen),
      },
      estadoCol,
    ],
    filtros: [
      { name: 'id_sede', label: 'Sede', options: opcSedes },
      { name: 'tipo_almacen', label: 'Tipo', options: TIPOS_ALMACEN },
      { name: 'estado', label: 'Estado', options: ESTADOS },
    ],
    fields: [
      {
        name: 'id_sede',
        label: 'Sede',
        type: 'select',
        options: opcSedes,
        soloAlCrear: true,
        ayuda: 'La sede de un almacén no se cambia después (el inventario se organiza por sede).',
      },
      { name: 'nombre', label: 'Nombre', min: 3, max: 100 },
      { name: 'tipo_almacen', label: 'Tipo de almacén', type: 'select', options: TIPOS_ALMACEN },
    ],
    detalle: [
      { label: 'Código', value: (r) => <Mono>{String(r.id_almacen)}</Mono> },
      { label: 'Sede', value: (r) => r.sede },
      { label: 'Tipo', value: (r) => labelDe(TIPOS_ALMACEN, r.tipo_almacen) },
    ],
  };
  return <ResourcePage config={config} />;
}

export function CatalogoRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="productos" replace />} />
      <Route path="productos" element={<ProductosPage />} />
      <Route path="categorias" element={<ResourcePage key="categorias" config={categoriasConfig} />} />
      <Route path="proveedores" element={<ResourcePage key="proveedores" config={proveedoresConfig} />} />
      <Route path="clientes" element={<ResourcePage key="clientes" config={clientesConfig} />} />
      <Route path="sedes" element={<ResourcePage key="sedes" config={sedesConfig} />} />
      <Route path="almacenes" element={<AlmacenesPage />} />
    </Routes>
  );
}
