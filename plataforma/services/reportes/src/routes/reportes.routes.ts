// Rutas públicas /v1 (detrás del gateway: /api/reportes/*). Solo lectura: ADMINISTRADOR, GERENCIA y AUDITOR.
import { z } from 'zod';
import { requireAuth, rolesCon, type ServiceApp } from '@empresa/shared';
import type { Config } from '../config';
import { aCsv } from '../services/csv';
import type { ConsultasService } from '../services/consultas.service';
import type { ReportesService } from '../services/reportes.service';
import { VISTAS } from '../services/vistas';

const nParam = z.object({ n: z.coerce.number().int().min(1).max(20) });

export async function reportesRoutes(
  app: ServiceApp,
  deps: { reportes: ReportesService; consultas: ConsultasService; config: Config },
) {
  const { reportes, consultas, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('reportes', 'leer'));

  app.get('/v1', { schema: { tags: ['reportes'] }, onRequest: lectura }, async () => reportes.catalogo());

  for (const v of VISTAS) {
    app.get(
      `/v1/${v.slug}`,
      {
        schema: {
          tags: ['reportes'],
          summary: v.titulo,
          description: `${v.descripcion} Filtros: ${Object.keys(v.filtros).join(', ') || 'ninguno'}. ?format=csv exporta.`,
        },
        onRequest: lectura,
      },
      async (req, reply) => {
        const r = await reportes.consultar(v.slug, req.query);
        if (r.tipo === 'json') return r.cuerpo;
        const nombre = `${v.slug}-${config.REPORT_CUTOFF_DATE}.csv`;
        if (r.truncado) reply.header('x-truncado', 'true');
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${nombre}"`)
          .header('cache-control', 'no-store')
          .send(aCsv(v.columnas, r.filas, v.numericas));
      },
    );
  }

  // ---------- laboratorio SQL (consultas fijas de db/07) ----------
  app.get('/v1/consultas', { schema: { tags: ['consultas'] }, onRequest: lectura }, async () =>
    consultas.listar(),
  );
  app.get(
    '/v1/consultas/:n',
    { schema: { tags: ['consultas'], params: nParam }, onRequest: lectura },
    async (req) => consultas.detalle(req.params.n),
  );
  app.post(
    '/v1/consultas/:n/ejecutar',
    { schema: { tags: ['consultas'], params: nParam }, onRequest: lectura },
    async (req) => consultas.ejecutar(req.params.n),
  );
}
