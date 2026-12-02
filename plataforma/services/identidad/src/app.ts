import cookie from '@fastify/cookie';
import { InternalClient, buildServer, createPool, type DbPool } from '@empresa/shared';
import type { Config } from './config';
import { UsuariosRepository } from './repositories/usuarios.repo';
import { EmpleadosRepository } from './repositories/empleados.repo';
import { TokensRepository } from './repositories/tokens.repo';
import { AuditoriaRepository } from './repositories/auditoria.repo';
import { AuthService } from './services/auth.service';
import { AdminService, type SedesLookup } from './services/admin.service';
import { authRoutes } from './routes/auth.routes';
import { adminRoutes } from './routes/admin.routes';

export interface AppDeps {
  pool?: DbPool;
  sedes?: SedesLookup;
}

/** Consulta a catalogo por HTTP (identidad nunca lee la base de catalogo). */
export function catalogoSedesLookup(config: Config): SedesLookup {
  const client = new InternalClient({
    baseUrl: config.CATALOGO_URL,
    serviceToken: config.INTERNAL_SERVICE_TOKEN,
    service: 'catalogo',
  });
  return {
    async existeSede(idSede, requestId) {
      try {
        await client.get(`/internal/sedes/${idSede}`, { requestId });
        return true;
      } catch (e) {
        if ((e as { status?: number }).status === 404) return false;
        throw e;
      }
    },
  };
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const pool =
    deps.pool ??
    createPool({ connectionString: config.DATABASE_URL_IDENTIDAD, application_name: 'svc-identidad' });
  const app = await buildServer({
    service: 'identidad',
    description: 'Autenticación, empleados, usuarios y auditoría de accesos.',
    pool,
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    constraintMessages: {
      uq_usuarios_nombre: 'Ya existe un usuario con ese nombre.',
      uq_usuarios_empleado: 'Ese empleado ya tiene usuario.',
      uq_empleados_doc: 'Ya existe un empleado con ese documento.',
      uq_empleados_correo: 'Ya existe un empleado con ese correo.',
      ck_empleados_correo: 'El correo no tiene un formato válido.',
      fk_auditoria_usuario: 'El usuario de auditoría no existe.',
      fk_usuarios_empleado: 'El empleado no existe.',
    },
  });
  await app.register(cookie);

  const usuarios = new UsuariosRepository(pool);
  const tokens = new TokensRepository(pool);
  const auditoria = new AuditoriaRepository(pool);
  const empleados = new EmpleadosRepository(pool);
  const auth = new AuthService(pool, usuarios, tokens, auditoria, config.JWT_SECRET, app.log);
  const admin = new AdminService(
    pool,
    empleados,
    usuarios,
    tokens,
    auditoria,
    deps.sedes ?? catalogoSedesLookup(config),
  );

  await authRoutes(app, { auth, config });
  await adminRoutes(app, { admin, auditoria, empleados, config });

  app.addHook('onClose', async () => {
    if (!deps.pool) await pool.end();
  });
  return app;
}
