// Rutas públicas /v1 (detrás del gateway). Lectura: ADMINISTRADOR, GERENCIA, AUDITOR y VENDEDOR (su sede).
// Escritura: ADMINISTRADOR y VENDEDOR (su sede). El vendedor del pedido sale del token.
import { leerIdempotencyKey, requireAuth, rolesCon, type ServiceApp } from '@empresa/shared';
import type { FastifyReply } from 'fastify';
import type { Config } from '../config';
import type { DevolucionesService } from '../services/devoluciones.service';
import type { PedidosService } from '../services/pedidos.service';
import {
  devolucionCreate,
  devolucionesQuery,
  disponibilidadQuery,
  idParam,
  pagoCreate,
  pagoParams,
  pedidoCreate,
  pedidoParams,
  pedidosQuery,
} from '../schemas';

const enviar = (reply: FastifyReply, r: { status: number; body: unknown; repetida: boolean }) => {
  if (r.repetida) reply.header('idempotent-replayed', 'true');
  return reply.status(r.status).send(r.body);
};

export async function ventasRoutes(
  app: ServiceApp,
  deps: { pedidos: PedidosService; devoluciones: DevolucionesService; config: Config },
) {
  const { pedidos, devoluciones, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('ventas', 'leer'));
  const escritura = requireAuth(config.JWT_SECRET, rolesCon('ventas', 'escribir'));

  // ---------- pedidos ----------
  app.get(
    '/v1/pedidos',
    { schema: { tags: ['pedidos'], querystring: pedidosQuery }, onRequest: lectura },
    async (req) => pedidos.listar(req.user!, req.query, req.id),
  );
  app.get(
    '/v1/pedidos/disponibilidad',
    { schema: { tags: ['pedidos'], querystring: disponibilidadQuery }, onRequest: escritura },
    async (req) => pedidos.disponibilidad(req.user!, req.query.id_almacen, req.query.ids, req.id),
  );
  app.get(
    '/v1/pedidos/:idSede/:idPedido',
    { schema: { tags: ['pedidos'], params: pedidoParams }, onRequest: lectura },
    async (req) => pedidos.detalle(req.user!, req.params.idSede, req.params.idPedido, req.id),
  );
  app.post(
    '/v1/pedidos',
    { schema: { tags: ['pedidos'], body: pedidoCreate }, onRequest: escritura },
    async (req, reply) =>
      enviar(reply, await pedidos.crear(req.user!, req.body, leerIdempotencyKey(req.headers), req.id)),
  );
  for (const accion of ['confirmar', 'entregar', 'anular'] as const)
    app.post(
      `/v1/pedidos/:idSede/:idPedido/${accion}`,
      { schema: { tags: ['pedidos'], params: pedidoParams }, onRequest: escritura },
      async (req) => pedidos.transicion(req.user!, accion, req.params.idSede, req.params.idPedido, req.id),
    );
  app.post(
    '/v1/pedidos/:idSede/:idPedido/despachar',
    { schema: { tags: ['pedidos'], params: pedidoParams }, onRequest: escritura },
    async (req) => pedidos.despachar(req.user!, req.params.idSede, req.params.idPedido, req.id),
  );

  // ---------- pagos ----------
  app.post(
    '/v1/pedidos/:idSede/:idPedido/pagos',
    { schema: { tags: ['pagos'], params: pedidoParams, body: pagoCreate }, onRequest: escritura },
    async (req, reply) =>
      enviar(
        reply,
        await pedidos.registrarPago(
          req.user!,
          req.params.idSede,
          req.params.idPedido,
          req.body,
          leerIdempotencyKey(req.headers),
        ),
      ),
  );
  for (const accion of ['confirmar', 'rechazar'] as const)
    app.post(
      `/v1/pagos/:idSede/:idPago/${accion}`,
      { schema: { tags: ['pagos'], params: pagoParams }, onRequest: escritura },
      async (req) => pedidos.resolverPago(req.user!, accion, req.params.idSede, req.params.idPago),
    );

  // ---------- devoluciones ----------
  app.get(
    '/v1/devoluciones',
    { schema: { tags: ['devoluciones'], querystring: devolucionesQuery }, onRequest: lectura },
    async (req) => devoluciones.listar(req.user!, req.query, req.id),
  );
  app.get(
    '/v1/devoluciones/:id',
    { schema: { tags: ['devoluciones'], params: idParam }, onRequest: lectura },
    async (req) => devoluciones.detalle(req.user!, req.params.id, req.id),
  );
  app.post(
    '/v1/pedidos/:idSede/:idPedido/devoluciones',
    {
      schema: { tags: ['devoluciones'], params: pedidoParams, body: devolucionCreate },
      onRequest: escritura,
    },
    async (req, reply) =>
      enviar(
        reply,
        await devoluciones.crear(
          req.user!,
          req.params.idSede,
          req.params.idPedido,
          req.body,
          leerIdempotencyKey(req.headers),
          req.id,
        ),
      ),
  );
  app.post(
    '/v1/devoluciones/:id/aprobar',
    { schema: { tags: ['devoluciones'], params: idParam }, onRequest: escritura },
    async (req) => devoluciones.aprobar(req.user!, req.params.id, req.id),
  );
  app.post(
    '/v1/devoluciones/:id/rechazar',
    { schema: { tags: ['devoluciones'], params: idParam }, onRequest: escritura },
    async (req) => devoluciones.rechazar(req.user!, req.params.id, req.id),
  );
}
