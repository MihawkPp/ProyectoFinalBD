import { buildServer, createPool, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { CatalogoClient, type CatalogoPort } from './clients/catalogo.client';
import {
  IdempotenciaRepository,
  InventariosRepository,
  MovimientosRepository,
} from './repositories/inventarios.repo';
import { TransferenciasRepository } from './repositories/transferencias.repo';
import { InventariosService } from './services/inventarios.service';
import { TransferenciasService } from './services/transferencias.service';
import { inventariosRoutes } from './routes/inventarios.routes';
import { internalRoutes } from './routes/internal.routes';

export interface AppDeps {
  pool?: DbPool;
  catalogo?: CatalogoPort;
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ??
    createPool({ connectionString: config.DATABASE_URL_INVENTARIOS, application_name: 'svc-inventarios' });
  const app = await buildServer({
    service: 'inventarios',
    description: 'Existencias por sede y almacén, ajustes, kardex y transferencias.',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    constraintMessages: {
      ck_inv_existencia: 'Stock insuficiente: la operación dejaría existencias negativas.',
      ck_transf_almacenes: 'El origen y el destino deben ser almacenes distintos.',
      ck_transf_fechas: 'Las fechas de la transferencia no son coherentes.',
      ck_transf_estado_fechas: 'El estado y las fechas de la transferencia no son coherentes.',
      ck_app_movimientos_motivo: 'El ajuste necesita un motivo.',
      pk_detalle_transferencia: 'Hay productos repetidos en la transferencia.',
    },
  });

  const catalogo =
    deps.catalogo ??
    new CatalogoClient(
      { baseUrl: config.CATALOGO_URL, serviceToken: config.INTERNAL_SERVICE_TOKEN },
      config.CATALOGO_CACHE_SECONDS * 1000,
    );
  const inv = new InventariosService(
    pool,
    new InventariosRepository(pool),
    new MovimientosRepository(pool),
    new IdempotenciaRepository(),
    catalogo,
  );
  const transf = new TransferenciasService(
    pool,
    new TransferenciasRepository(pool),
    inv,
    config.REPORT_CUTOFF_DATE,
  );

  await inventariosRoutes(app, { inv, transf, config });
  await internalRoutes(app, { inv, config });

  app.addHook('onClose', async () => {
    if (!deps.pool) await pool.end();
  });
  return app;
}
