// Rutas públicas /v1 (detrás del gateway). Lectura: ADMINISTRADOR, GERENCIA, COMPRAS, AUDITOR.
// Escritura: ADMINISTRADOR y COMPRAS. El empleado que emite la orden sale del token.
import { leerIdempotencyKey, requireAuth, rolesCon, type ServiceApp } from '@empresa/shared';
import type { Config } from '../config';
import type { OrdenesService } from '../services/ordenes.service';
import type { RecepcionesService } from '../services/recepciones.service';
import { idParam, ordenCreate, ordenesQuery, pendientesQuery, recepcionBody } from '../schemas';

export async function comprasRoutes(
  app: ServiceApp,
  deps: { ordenes: OrdenesService; recepciones: RecepcionesService; config: Config },
) {
  const { ordenes, recepciones, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('compras', 'leer'));
  const escritura = requireAuth(config.JWT_SECRET, rolesCon('compras', 'escribir'));

  app.get(
    '/v1/ordenes',
    { schema: { tags: ['órdenes'], querystring: ordenesQuery }, onRequest: lectura },
    async (req) => ordenes.listar(req.query, req.id),
  );
  app.get(
    '/v1/ordenes/pendientes',
    { schema: { tags: ['órdenes'], querystring: pendientesQuery }, onRequest: lectura },
    async (req) => ordenes.pendientes(req.query, req.id),
  );
  app.get(
    '/v1/ordenes/:id',
    { schema: { tags: ['órdenes'], params: idParam }, onRequest: lectura },
    async (req) => ordenes.detalle(req.params.id, req.id),
  );
  app.post(
    '/v1/ordenes',
    { schema: { tags: ['órdenes'], body: ordenCreate }, onRequest: escritura },
    async (req, reply) => {
      const r = await ordenes.crear(req.user!, req.body, leerIdempotencyKey(req.headers), req.id);
      if (r.repetida) reply.header('idempotent-replayed', 'true');
      return reply.status(r.status).send(r.body);
    },
  );
  app.post(
    '/v1/ordenes/:id/cancelar',
    { schema: { tags: ['órdenes'], params: idParam }, onRequest: escritura },
    async (req) => ordenes.cancelar(req.params.id, req.id),
  );
  app.post(
    '/v1/ordenes/:id/recepciones',
    { schema: { tags: ['recepciones'], params: idParam, body: recepcionBody }, onRequest: escritura },
    async (req, reply) => {
      const r = await recepciones.registrar(
        req.user!,
        req.params.id,
        req.body,
        leerIdempotencyKey(req.headers),
        req.id,
      );
      if (r.repetida) reply.header('idempotent-replayed', 'true');
      return reply.status(r.status).send(r.body);
    },
  );
}
