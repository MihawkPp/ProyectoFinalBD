import { buildServer, createPool, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { createRepositories } from './repositories/catalogo.repos';
import { CatalogoService } from './services/catalogo.service';
import { catalogoRoutes } from './routes/catalogo.routes';
import { internalRoutes } from './routes/internal.routes';

export interface AppDeps {
  pool?: DbPool;
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ??
    createPool({ connectionString: config.DATABASE_URL_CATALOGO, application_name: 'svc-catalogo' });
  const app = await buildServer({
    service: 'catalogo',
    description: 'Sedes, almacenes, categorías, productos, proveedores y clientes.',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    constraintMessages: {
      uq_sedes_nombre: 'Ya existe una sede con ese nombre.',
      pk_sedes: 'Ya existe una sede con ese código.',
      uq_almacenes_nombre: 'Esa sede ya tiene un almacén con ese nombre.',
      fk_almacenes_sede: 'La sede no existe.',
      uq_categorias_nombre: 'Ya existe una categoría con ese nombre.',
      uq_productos_sku: 'Ya existe un producto con ese SKU.',
      fk_productos_categoria: 'La categoría no existe.',
      ck_productos_precio: 'El precio de lista debe ser mayor que cero.',
      uq_proveedores_ident: 'Ya existe un proveedor con esa identificación.',
      ck_proveedores_correo: 'El correo no tiene un formato válido.',
      pk_producto_proveedor: 'Ese proveedor ya está asociado al producto.',
      fk_pp_producto: 'El producto no existe.',
      fk_pp_proveedor: 'El proveedor no existe.',
      ck_pp_costo: 'El costo de referencia no puede ser negativo.',
      ck_pp_plazo: 'El plazo de entrega debe ser mayor que cero.',
      uq_clientes_doc: 'Ya existe un cliente con ese tipo y número de documento.',
      ck_clientes_correo: 'El correo no tiene un formato válido.',
    },
  });

  const repos = createRepositories(pool);
  const svc = new CatalogoService(repos);
  await catalogoRoutes(app, { svc, config });
  await internalRoutes(app, { repos, config });

  app.addHook('onClose', async () => {
    if (!deps.pool) await pool.end();
  });
  return app;
}
