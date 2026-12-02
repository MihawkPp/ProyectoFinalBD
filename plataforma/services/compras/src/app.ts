import { OutboxRepository, buildServer, createPool, requireServiceToken, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { CatalogoClient, type CatalogoPort } from './clients/catalogo.client';
import { IdentidadClient, type IdentidadPort } from './clients/identidad.client';
import { InventariosClient, type InventariosPort } from './clients/inventarios.client';
import { OrdenesRepository } from './repositories/ordenes.repo';

import { OrdenesService } from './services/ordenes.service';
import { RecepcionesService, type Fallas } from './services/recepciones.service';
import { comprasRoutes } from './routes/compras.routes';

export interface AppDeps {
  pool?: DbPool;
  catalogo?: CatalogoPort;
  inventarios?: InventariosPort;
  identidad?: IdentidadPort;
  fallas?: Fallas;
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ??
    createPool({ connectionString: config.DATABASE_URL_COMPRAS, application_name: 'svc-compras' });
  const app = await buildServer({
    service: 'compras',
    description: 'Órdenes de compra, recepciones de mercancía y compras pendientes.',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    constraintMessages: {
      ck_oc_fechas: 'La fecha estimada no puede ser anterior a la fecha de la orden.',
      ck_oc_estado: 'Estado de orden no válido.',
      ck_doc_cantidad: 'La cantidad solicitada debe ser mayor que 0.',
      ck_doc_costo: 'El costo unitario no puede ser negativo.',
      ck_dr_cantidad: 'La cantidad recibida debe ser mayor que 0.',
      pk_detalle_orden_compra: 'Hay productos repetidos en la orden.',
      pk_detalle_recepcion: 'Hay productos repetidos en la recepción.',
      uq_app_outbox_clave:
        'Ya hay una recepción de esta orden en proceso. Intente de nuevo en unos segundos.',
    },
  });

  const svc = { baseUrl: '', serviceToken: config.INTERNAL_SERVICE_TOKEN };
  const catalogo =
    deps.catalogo ??
    new CatalogoClient({ ...svc, baseUrl: config.CATALOGO_URL }, config.CATALOGO_CACHE_SECONDS * 1000);
  const inventarios = deps.inventarios ?? new InventariosClient({ ...svc, baseUrl: config.INVENTARIOS_URL });
  const identidad = deps.identidad ?? new IdentidadClient({ ...svc, baseUrl: config.IDENTIDAD_URL });

  const repo = new OrdenesRepository(pool);
  const outbox = new OutboxRepository(pool);
  const ordenes = new OrdenesService(pool, repo, outbox, catalogo, identidad);
  const recepciones = new RecepcionesService(pool, repo, outbox, inventarios, ordenes, deps.fallas);

  await comprasRoutes(app, { ordenes, recepciones, config });

  // Reintento bajo demanda (Cloud Scheduler en Cloud Run, donde no hay CPU entre peticiones para el
  // temporizador de abajo; ahí OUTBOX_INTERVAL_SECONDS=0). Es seguro repetirlo: inventarios es idempotente.
  app.post(
    '/internal/outbox/procesar',
    { onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN), schema: { hide: true } },
    async () => ({ completadas: await recepciones.procesarPendientes() }),
  );

  // Reintento en segundo plano de recepciones pendientes de confirmar con inventarios.
  let timer: NodeJS.Timeout | undefined;
  if (config.OUTBOX_INTERVAL_SECONDS > 0) {
    let ocupado = false;
    timer = setInterval(() => {
      if (ocupado) return;
      ocupado = true;
      recepciones
        .procesarPendientes()
        .then((n) => n > 0 && app.log.info({ completadas: n }, 'recepciones pendientes completadas'))
        .catch((e: unknown) => app.log.warn({ err: e }, 'reintento de recepciones falló'))
        .finally(() => (ocupado = false));
    }, config.OUTBOX_INTERVAL_SECONDS * 1000);
    timer.unref();
  }

  app.decorate('recepciones', recepciones);
  app.addHook('onClose', async () => {
    if (timer) clearInterval(timer);
    if (!deps.pool) await pool.end();
  });
  return app;
}
