// Rutas /internal/* (solo con x-service-token; el gateway no las publica).
import { requireServiceToken, type ServiceApp } from '@empresa/shared';
import type { Config } from '../config';
import type { InventariosService } from '../services/inventarios.service';
import { existenciasBody, movimientosBody } from '../schemas';

export async function internalRoutes(app: ServiceApp, deps: { inv: InventariosService; config: Config }) {
  const { inv, config } = deps;
  const opts = { onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN) };

  // compras (ENTRADA), ventas (SALIDA al despachar, ENTRADA al aprobar devoluciones)
  app.post(
    '/internal/movimientos',
    { ...opts, schema: { hide: true, body: movimientosBody } },
    async (req, reply) => {
      const r = await inv.movimientoIdempotente(req.body, req.id);
      if (r.repetida) reply.header('idempotent-replayed', 'true');
      return reply.status(r.status).send(r.body);
    },
  );

  // ventas verifica stock para el asistente de pedido (VENDEDOR no tiene acceso público a inventarios)
  app.post(
    '/internal/existencias/consulta',
    { ...opts, schema: { hide: true, body: existenciasBody } },
    async (req) => inv.existencias(req.body.id_almacen, req.body.ids, req.id),
  );
}
