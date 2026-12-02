import { buildServer, createPool, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { ReportesService } from './services/reportes.service';
import { ConsultasService, cargarConsultas, type ConsultaFija } from './services/consultas.service';
import { reportesRoutes } from './routes/reportes.routes';

export interface AppDeps {
  pool?: DbPool;
  consultas?: ConsultaFija[];
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ??
    createPool({ connectionString: config.DATABASE_URL_REPORTES, application_name: 'svc-reportes' });
  const app = await buildServer({
    service: 'reportes',
    description:
      'Reportes de solo lectura sobre las vistas FDW de empresa-reportes y laboratorio de las 20 consultas fijas.',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
  });

  const opts = { fechaCorte: config.REPORT_CUTOFF_DATE, statementTimeout: config.REPORT_STATEMENT_TIMEOUT };
  const reportes = new ReportesService(pool, opts);
  const consultas = new ConsultasService(pool, deps.consultas ?? cargarConsultas(config.consultasDir), opts);

  await reportesRoutes(app, { reportes, consultas, config });

  app.addHook('onClose', async () => {
    if (!deps.pool) await pool.end();
  });
  return app;
}
