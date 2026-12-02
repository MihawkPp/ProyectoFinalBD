import { OutboxRepository, buildServer, createPool, requireServiceToken, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { CatalogoClient, type CatalogoPort } from './clients/catalogo.client';
import { IdentidadClient, type IdentidadPort } from './clients/identidad.client';
import { InventariosClient, type InventariosPort } from './clients/inventarios.client';
import { PedidosRepository } from './repositories/pedidos.repo';
import { DevolucionesRepository } from './repositories/devoluciones.repo';
import { PedidosService } from './services/pedidos.service';
import { DevolucionesService } from './services/devoluciones.service';
import { SagaService, type Fallas } from './services/saga.service';
import { ventasRoutes } from './routes/ventas.routes';

export interface AppDeps {
  pool?: DbPool;
  catalogo?: CatalogoPort;
  inventarios?: InventariosPort;
  identidad?: IdentidadPort;
  fallas?: Fallas;
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ?? createPool({ connectionString: config.DATABASE_URL_VENTAS, application_name: 'svc-ventas' });
  const app = await buildServer({
    service: 'ventas',
    description: 'Pedidos de venta, pagos y devoluciones (con salida y entrada de inventario).',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    constraintMessages: {
      ck_pedidos_estado: 'Estado de pedido no válido.',
      ck_pedidos_total: 'El total del pedido no puede ser negativo.',
      ck_dped_cantidad: 'La cantidad debe ser mayor que 0.',
      ck_dped_precio: 'El precio unitario no puede ser negativo.',
      pk_detalle_pedido: 'Hay productos repetidos en el pedido.',
      ck_pagos_valor: 'El valor del pago debe ser mayor que 0.',
      ck_pagos_medio: 'Medio de pago no válido.',
      ck_pagos_estado: 'Estado de pago no válido.',
      ck_dev_motivo: 'El motivo de la devolución es obligatorio.',
      ck_dev_estado: 'Estado de devolución no válido.',
      ck_dd_cantidad: 'La cantidad devuelta debe ser mayor que 0.',
      ck_dd_condicion: 'Condición de producto no válida.',
      pk_detalle_devolucion: 'Hay productos repetidos en la devolución.',
      uq_app_outbox_clave:
        'Ya hay una operación de este documento en proceso. Intente de nuevo en unos segundos.',
    },
  });

  const svc = { baseUrl: '', serviceToken: config.INTERNAL_SERVICE_TOKEN };
  const catalogo =
    deps.catalogo ??
    new CatalogoClient({ ...svc, baseUrl: config.CATALOGO_URL }, config.CATALOGO_CACHE_SECONDS * 1000);
  const inventarios = deps.inventarios ?? new InventariosClient({ ...svc, baseUrl: config.INVENTARIOS_URL });
  const identidad = deps.identidad ?? new IdentidadClient({ ...svc, baseUrl: config.IDENTIDAD_URL });

  const pedidosRepo = new PedidosRepository(pool);
  const devolucionesRepo = new DevolucionesRepository(pool);
  const outbox = new OutboxRepository(pool);
  const saga = new SagaService(pool, pedidosRepo, devolucionesRepo, outbox, inventarios, deps.fallas);
  const pedidos = new PedidosService(
    pool,
    pedidosRepo,
    devolucionesRepo,
    catalogo,
    inventarios,
    identidad,
    saga,
  );
  const devoluciones = new DevolucionesService(pool, devolucionesRepo, pedidosRepo, catalogo, saga);

  await ventasRoutes(app, { pedidos, devoluciones, config });

  // Reintento bajo demanda (Cloud Scheduler en Cloud Run, donde no hay CPU entre peticiones para el
  // temporizador de abajo; ahí OUTBOX_INTERVAL_SECONDS=0). Es seguro repetirlo: inventarios es idempotente.
  app.post(
    '/internal/outbox/procesar',
    { onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN), schema: { hide: true } },
    async () => ({ completadas: await saga.procesarPendientes() }),
  );

  // Reintento en segundo plano de despachos y aprobaciones pendientes de confirmar con inventarios.
  let timer: NodeJS.Timeout | undefined;
  if (config.OUTBOX_INTERVAL_SECONDS > 0) {
    let ocupado = false;
    timer = setInterval(() => {
      if (ocupado) return;
      ocupado = true;
      saga
        .procesarPendientes()
        .then((n) => n > 0 && app.log.info({ completadas: n }, 'operaciones pendientes completadas'))
        .catch((e: unknown) => app.log.warn({ err: e }, 'reintento de operaciones pendientes falló'))
        .finally(() => (ocupado = false));
    }, config.OUTBOX_INTERVAL_SECONDS * 1000);
    timer.unref();
  }

  app.decorate('saga', saga);
  app.addHook('onClose', async () => {
    if (timer) clearInterval(timer);
    if (!deps.pool) await pool.end();
  });
  return app;
}
