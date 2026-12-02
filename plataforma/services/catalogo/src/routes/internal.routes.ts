// Rutas /internal/* para otros servicios (solo con x-service-token; el gateway no las publica).
import { notFound, requireServiceToken, type ServiceApp } from '@empresa/shared';
import type { Repositories } from '../repositories/catalogo.repos';
import type { Config } from '../config';
import { almacenesInternalQuery, costosBody, idParam, idsBody } from '../schemas';

export async function internalRoutes(app: ServiceApp, deps: { repos: Repositories; config: Config }) {
  const { repos, config } = deps;
  const opts = { onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN) };
  const uno = async <T>(p: Promise<T | null>, msg: string): Promise<T> => {
    const r = await p;
    if (!r) throw notFound(msg);
    return r;
  };

  // identidad valida empleados.id_sede
  app.get('/internal/sedes', { ...opts, schema: { hide: true } }, async () => repos.sedes.all());
  app.get('/internal/sedes/:id', { ...opts, schema: { hide: true, params: idParam } }, async (req) =>
    uno(repos.sedes.findById(req.params.id), 'La sede no existe.'),
  );

  // inventarios, compras y ventas: id_sede y tipo de un almacén; almacén de DEVOLUCIONES por tipo
  app.get(
    '/internal/almacenes',
    { ...opts, schema: { hide: true, querystring: almacenesInternalQuery } },
    async (req) =>
      repos.almacenes.all({
        tipo_almacen: req.query.tipo,
        id_sede: req.query.id_sede,
        estado: req.query.estado,
      }),
  );
  app.get('/internal/almacenes/:id', { ...opts, schema: { hide: true, params: idParam } }, async (req) =>
    uno(repos.almacenes.findById(req.params.id), 'El almacén no existe.'),
  );
  app.post('/internal/almacenes/lookup', { ...opts, schema: { hide: true, body: idsBody } }, async (req) =>
    repos.almacenes.findMany(req.body.ids),
  );

  // instantánea del catálogo de productos (pocos cientos): inventarios la cachea para filtros y nombres
  app.get('/internal/productos', { ...opts, schema: { hide: true } }, async () => repos.productos.all());

  // productos por lote: estado, precio_lista y categoría (ventas, compras, inventarios)
  app.post('/internal/productos/lookup', { ...opts, schema: { hide: true, body: idsBody } }, async (req) =>
    repos.productos.findMany(req.body.ids),
  );

  // ventas: instantánea de clientes (nombres y búsqueda en el listado de pedidos) y cliente ACTIVO
  app.get('/internal/clientes', { ...opts, schema: { hide: true } }, async () => repos.clientes.all());
  app.get('/internal/clientes/:id', { ...opts, schema: { hide: true, params: idParam } }, async (req) =>
    uno(repos.clientes.findById(req.params.id), 'El cliente no existe.'),
  );
  app.post('/internal/clientes/lookup', { ...opts, schema: { hide: true, body: idsBody } }, async (req) =>
    repos.clientes.findMany(req.body.ids),
  );

  // compras: proveedores (instantánea para nombres y filtros), proveedor y costo de referencia por producto
  app.get('/internal/proveedores', { ...opts, schema: { hide: true } }, async () => repos.proveedores.all());
  app.get('/internal/proveedores/:id', { ...opts, schema: { hide: true, params: idParam } }, async (req) =>
    uno(repos.proveedores.findById(req.params.id), 'El proveedor no existe.'),
  );
  app.post(
    '/internal/producto-proveedor/costos',
    { ...opts, schema: { hide: true, body: costosBody } },
    async (req) => repos.productoProveedor.costos(req.body.id_proveedor, req.body.ids),
  );
}
