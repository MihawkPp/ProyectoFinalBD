// Rutas públicas /v1 (detrás del gateway). Lectura: cualquier rol autenticado. Escritura: ADMINISTRADOR.
import type { z } from 'zod';
import { requireAuth, rolesCon, type ServiceApp } from '@empresa/shared';
import type { CatalogoService, Entidad } from '../services/catalogo.service';
import type { Config } from '../config';
import * as s from '../schemas';

interface Recurso {
  entidad: Entidad;
  path: string;
  tag: string;
  query: z.ZodType;
  create: z.ZodType;
  update: z.ZodType;
  detalle?: (svc: CatalogoService, id: number) => Promise<unknown>;
}

const RECURSOS: Recurso[] = [
  {
    entidad: 'sedes',
    path: 'sedes',
    tag: 'sedes',
    query: s.sedesQuery,
    create: s.sedeCreate,
    update: s.sedeUpdate,
    detalle: (svc, id) => svc.sede(id),
  },
  {
    entidad: 'almacenes',
    path: 'almacenes',
    tag: 'almacenes',
    query: s.almacenesQuery,
    create: s.almacenCreate,
    update: s.almacenUpdate,
  },
  {
    entidad: 'categorias',
    path: 'categorias',
    tag: 'categorías',
    query: s.categoriasQuery,
    create: s.categoriaCreate,
    update: s.categoriaUpdate,
  },
  {
    entidad: 'productos',
    path: 'productos',
    tag: 'productos',
    query: s.productosQuery,
    create: s.productoCreate,
    update: s.productoUpdate,
    detalle: (svc, id) => svc.producto(id),
  },
  {
    entidad: 'proveedores',
    path: 'proveedores',
    tag: 'proveedores',
    query: s.proveedoresQuery,
    create: s.proveedorCreate,
    update: s.proveedorUpdate,
    detalle: (svc, id) => svc.proveedor(id),
  },
  {
    entidad: 'clientes',
    path: 'clientes',
    tag: 'clientes',
    query: s.clientesQuery,
    create: s.clienteCreate,
    update: s.clienteUpdate,
  },
];

export async function catalogoRoutes(app: ServiceApp, deps: { svc: CatalogoService; config: Config }) {
  const { svc, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('catalogo', 'leer'));
  const escritura = requireAuth(config.JWT_SECRET, rolesCon('catalogo', 'escribir'));

  for (const r of RECURSOS) {
    app.get(
      `/v1/${r.path}`,
      { schema: { tags: [r.tag], querystring: r.query }, onRequest: lectura },
      async (req) => svc.list(r.entidad, req.query as Parameters<CatalogoService['list']>[1]),
    );
    app.get(
      `/v1/${r.path}/:id`,
      { schema: { tags: [r.tag], params: s.idParam }, onRequest: lectura },
      async (req) => (r.detalle ? r.detalle(svc, req.params.id) : svc.get(r.entidad, req.params.id)),
    );
    app.post(
      `/v1/${r.path}`,
      { schema: { tags: [r.tag], body: r.create }, onRequest: escritura },
      async (req, reply) =>
        reply.status(201).send(await svc.create(r.entidad, req.body as Record<string, unknown>)),
    );
    app.patch(
      `/v1/${r.path}/:id`,
      { schema: { tags: [r.tag], params: s.idParam, body: r.update }, onRequest: escritura },
      async (req) => svc.update(r.entidad, req.params.id, req.body as Record<string, unknown>),
    );
  }

  // ---------- relación producto-proveedor ----------
  app.post(
    '/v1/producto-proveedor',
    { schema: { tags: ['producto-proveedor'], body: s.productoProveedorCreate }, onRequest: escritura },
    async (req, reply) => reply.status(201).send(await svc.createProductoProveedor(req.body)),
  );
  app.patch(
    '/v1/producto-proveedor/:idProducto/:idProveedor',
    {
      schema: { tags: ['producto-proveedor'], params: s.ppParams, body: s.productoProveedorUpdate },
      onRequest: escritura,
    },
    async (req) => svc.updateProductoProveedor(req.params.idProducto, req.params.idProveedor, req.body),
  );
}
