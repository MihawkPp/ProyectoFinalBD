import { pageOf, requireAuth, requireServiceToken, rolesCon, type ServiceApp } from '@empresa/shared';
import type { AdminService } from '../services/admin.service';
import type { AuditoriaRepository } from '../repositories/auditoria.repo';
import type { EmpleadosRepository } from '../repositories/empleados.repo';
import type { Config } from '../config';
import {
  auditoriaInternalBody,
  auditoriaQuery,
  empleadoCreate,
  empleadoUpdate,
  empleadosLookupBody,
  empleadosQuery,
  idParam,
  resetPasswordBody,
  usuarioCreate,
  usuarioUpdate,
  usuariosQuery,
} from '../schemas';

export async function adminRoutes(
  app: ServiceApp,
  deps: {
    admin: AdminService;
    auditoria: AuditoriaRepository;
    empleados: EmpleadosRepository;
    config: Config;
  },
) {
  const { admin, auditoria, empleados, config } = deps;
  const lectura = requireAuth(config.JWT_SECRET, rolesCon('identidad', 'leer')); // ADMINISTRADOR, GERENCIA, AUDITOR
  const escritura = requireAuth(config.JWT_SECRET, rolesCon('identidad', 'escribir')); // ADMINISTRADOR

  // ---------- auditoría ----------
  app.get(
    '/v1/auditoria',
    { schema: { tags: ['auditoría'], querystring: auditoriaQuery }, onRequest: lectura },
    async (req) => {
      const { rows, total } = await auditoria.list(req.query);
      return pageOf(rows, total, req.query);
    },
  );

  app.post(
    '/internal/auditoria',
    {
      schema: { hide: true, body: auditoriaInternalBody },
      onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN),
    },
    async (req, reply) => {
      const id = await auditoria.insert(req.body.id_usuario, req.body.accion, req.body.objeto);
      return reply.status(201).send({ id_auditoria: id });
    },
  );

  // compras y ventas: nombre del empleado que registró un documento (sin datos sensibles)
  app.post(
    '/internal/empleados/lookup',
    {
      schema: { hide: true, body: empleadosLookupBody },
      onRequest: requireServiceToken(config.INTERNAL_SERVICE_TOKEN),
    },
    async (req) => empleados.lookup(req.body.ids),
  );

  // ---------- empleados ----------
  app.get(
    '/v1/empleados',
    { schema: { tags: ['empleados'], querystring: empleadosQuery }, onRequest: lectura },
    async (req) => admin.listEmpleados(req.query),
  );
  app.get(
    '/v1/empleados/:id',
    { schema: { tags: ['empleados'], params: idParam }, onRequest: lectura },
    async (req) => admin.getEmpleado(req.params.id),
  );
  app.post(
    '/v1/empleados',
    { schema: { tags: ['empleados'], body: empleadoCreate }, onRequest: escritura },
    async (req, reply) =>
      reply.status(201).send(await admin.createEmpleado(req.body, req.user!.idUsuario, req.id)),
  );
  app.patch(
    '/v1/empleados/:id',
    { schema: { tags: ['empleados'], params: idParam, body: empleadoUpdate }, onRequest: escritura },
    async (req) => admin.updateEmpleado(req.params.id, req.body, req.user!, req.id),
  );

  // ---------- usuarios ----------
  app.get(
    '/v1/usuarios',
    { schema: { tags: ['usuarios'], querystring: usuariosQuery }, onRequest: lectura },
    async (req) => admin.listUsuarios(req.query),
  );
  app.get(
    '/v1/usuarios/:id',
    { schema: { tags: ['usuarios'], params: idParam }, onRequest: lectura },
    async (req) => admin.getUsuario(req.params.id),
  );
  app.post(
    '/v1/usuarios',
    { schema: { tags: ['usuarios'], body: usuarioCreate }, onRequest: escritura },
    async (req, reply) => reply.status(201).send(await admin.createUsuario(req.body, req.user!.idUsuario)),
  );
  app.patch(
    '/v1/usuarios/:id',
    { schema: { tags: ['usuarios'], params: idParam, body: usuarioUpdate }, onRequest: escritura },
    async (req) => admin.updateUsuario(req.params.id, req.body, req.user!.idUsuario),
  );
  app.post(
    '/v1/usuarios/:id/password',
    { schema: { tags: ['usuarios'], params: idParam, body: resetPasswordBody }, onRequest: escritura },
    async (req, reply) => {
      await admin.resetPassword(req.params.id, req.body.password, req.user!.idUsuario);
      return reply.status(204).send();
    },
  );
}
