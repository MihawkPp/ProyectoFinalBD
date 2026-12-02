// Rutas públicas /v1 (detrás del gateway). Lectura: ADMINISTRADOR, GERENCIA, INVENTARIO (su sede), AUDITOR.
// Escritura: ADMINISTRADOR e INVENTARIO (su sede). El alcance por sede se aplica en los servicios.
import { requireAuth, rolesCon, type ServiceApp } from '@empresa/shared';
import type { Config } from '../config';
import type { InventariosService } from '../services/inventarios.service';
import type { TransferenciasService } from '../services/transferencias.service';
import {
  ajusteBody,
  idParam,
  inventariosQuery,
  kardexParams,
  kardexQuery,
  recibirBody,
  transferenciaCreate,
  transferenciasQuery,
} from '../schemas';
import { z } from 'zod';

export async function inventariosRoutes(
  app: ServiceApp,
  deps: { inv: InventariosService; transf: TransferenciasService; config: Config },
) {
  const { inv, transf, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('inventarios', 'leer'));
  const escritura = requireAuth(config.JWT_SECRET, rolesCon('inventarios', 'escribir'));

  // ---------- existencias ----------
  app.get(
    '/v1/inventarios',
    { schema: { tags: ['existencias'], querystring: inventariosQuery }, onRequest: lectura },
    async (req) => inv.listar(req.user!, req.query, req.id),
  );
  app.get(
    '/v1/inventarios/resumen',
    {
      schema: {
        tags: ['existencias'],
        querystring: z.object({ id_sede: z.coerce.number().int().positive().optional() }),
      },
      onRequest: lectura,
    },
    async (req) => inv.resumen(req.user!, req.query.id_sede, req.id),
  );
  app.get(
    '/v1/inventarios/:idAlmacen/:idProducto/movimientos',
    { schema: { tags: ['existencias'], params: kardexParams, querystring: kardexQuery }, onRequest: lectura },
    async (req) => inv.kardex(req.user!, req.params.idAlmacen, req.params.idProducto, req.query),
  );
  app.post(
    '/v1/inventarios/ajustes',
    { schema: { tags: ['existencias'], body: ajusteBody }, onRequest: escritura },
    async (req, reply) => reply.status(201).send(await inv.ajustar(req.user!, req.body, req.id)),
  );

  // ---------- transferencias ----------
  app.get(
    '/v1/transferencias',
    { schema: { tags: ['transferencias'], querystring: transferenciasQuery }, onRequest: lectura },
    async (req) => transf.listar(req.user!, req.query, req.id),
  );
  app.get(
    '/v1/transferencias/en-transito',
    { schema: { tags: ['transferencias'] }, onRequest: lectura },
    async (req) => transf.enTransito(req.user!, req.id),
  );
  app.get(
    '/v1/transferencias/:id',
    { schema: { tags: ['transferencias'], params: idParam }, onRequest: lectura },
    async (req) => transf.detalle(req.user!, req.params.id, req.id),
  );
  app.post(
    '/v1/transferencias',
    { schema: { tags: ['transferencias'], body: transferenciaCreate }, onRequest: escritura },
    async (req, reply) => reply.status(201).send(await transf.crear(req.user!, req.body, req.id)),
  );
  app.post(
    '/v1/transferencias/:id/despachar',
    { schema: { tags: ['transferencias'], params: idParam }, onRequest: escritura },
    async (req) => transf.despachar(req.user!, req.params.id, req.id),
  );
  app.post(
    '/v1/transferencias/:id/recibir',
    { schema: { tags: ['transferencias'], params: idParam, body: recibirBody }, onRequest: escritura },
    async (req) => transf.recibir(req.user!, req.params.id, req.body, req.id),
  );
  app.post(
    '/v1/transferencias/:id/cancelar',
    { schema: { tags: ['transferencias'], params: idParam }, onRequest: escritura },
    async (req) => transf.cancelar(req.user!, req.params.id, req.id),
  );
}
