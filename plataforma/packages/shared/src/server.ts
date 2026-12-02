// Construcción común de servidores Fastify: request-id, logs, errores RFC 7807, /health, /ready, OpenAPI.
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
  hasZodFastifySchemaValidationErrors,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { randomUUID } from 'node:crypto';
import { AppError, isPgError, translatePgError, type ProblemDetails } from './errors';
import { checkReady, isConnectionError, type DbPool } from './db';
import { loggerOptions, scrubSecrets } from './logger';

export type App = FastifyInstance & { withTypeProvider: () => FastifyInstance };

const REQ_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

export interface BuildOptions {
  service: string;
  version?: string;
  description?: string;
  pool?: DbPool;
  /** Mensajes por nombre de restricción para traducir errores de PostgreSQL. */
  constraintMessages?: Record<string, string>;
  trustProxy?: boolean | string | number;
  bodyLimit?: number;
  /** Publica /docs (por defecto, fuera de producción). */
  docs?: boolean;
}

export function problemReply(reply: FastifyReply, req: FastifyRequest, problem: ProblemDetails) {
  return reply
    .status(problem.status)
    .header('content-type', 'application/problem+json; charset=utf-8')
    .send({ ...problem, instance: problem.instance ?? req.url.split('?')[0] });
}

export function errorToProblem(
  err: unknown,
  constraintMessages: Record<string, string> = {},
): ProblemDetails {
  if (err instanceof AppError) return err.toProblem();
  if (hasZodFastifySchemaValidationErrors(err)) {
    return new AppError(400, 'Solicitud inválida', 'Revise los datos enviados.', {
      type: 'solicitud-invalida',
      errors: err.validation.map((v) => ({
        campo: [
          err.validationContext,
          ...String(v.instancePath ?? '')
            .split('/')
            .filter(Boolean),
        ].join('.'),
        mensaje: v.message ?? 'valor inválido',
      })),
    }).toProblem();
  }
  if (isPgError(err)) {
    const t = translatePgError(err, constraintMessages);
    if (t) return t.toProblem();
  }
  if (isConnectionError(err)) {
    return new AppError(
      503,
      'Base de datos no disponible',
      'La base de datos se está reactivando. Intente de nuevo en unos segundos.',
      { type: 'base-despertando' },
    ).toProblem();
  }
  const fe = err as FastifyError;
  if (typeof fe?.statusCode === 'number' && fe.statusCode >= 400 && fe.statusCode < 500) {
    const titles: Record<number, string> = {
      400: 'Solicitud inválida',
      404: 'No encontrado',
      413: 'Cuerpo demasiado grande',
      415: 'Tipo de contenido no soportado',
      429: 'Demasiadas solicitudes',
    };
    return new AppError(
      fe.statusCode,
      titles[fe.statusCode] ?? 'Solicitud rechazada',
      titles[fe.statusCode] ?? 'Solicitud rechazada',
    ).toProblem();
  }
  return new AppError(500, 'Error interno', 'Ocurrió un error inesperado. Se registró para revisión.', {
    type: 'error-interno',
  }).toProblem();
}

function toTrustProxy(
  v: BuildOptions['trustProxy'],
): boolean | string | ((addr: string, hop: number) => boolean) {
  if (typeof v === 'number') return (_addr: string, hop: number) => hop < v;
  return v ?? false;
}

export async function buildServer(opts: BuildOptions) {
  const app = Fastify({
    logger: loggerOptions(opts.service),
    trustProxy: toTrustProxy(opts.trustProxy),
    bodyLimit: opts.bodyLimit ?? 256 * 1024,
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && REQ_ID_RE.test(h) ? h : randomUUID();
    },
    requestIdHeader: false,
    ajv: { customOptions: { coerceTypes: true } },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  app.setErrorHandler((err, req, reply) => {
    const problem = errorToProblem(err, opts.constraintMessages);
    if (problem.status >= 500) {
      req.log.error(
        {
          err: {
            message: scrubSecrets((err as Error)?.message ?? String(err)),
            code: (err as { code?: string })?.code,
            stack: (err as Error)?.stack,
          },
        },
        'error no controlado',
      );
    } else {
      req.log.info({ status: problem.status, type: problem.type }, 'solicitud rechazada');
    }
    if (problem.status === 429 && typeof problem.retryAfter === 'number')
      reply.header('retry-after', String(problem.retryAfter));
    return problemReply(reply, req, problem);
  });

  app.setNotFoundHandler((req, reply) =>
    problemReply(
      reply,
      req,
      new AppError(404, 'No encontrado', 'La ruta no existe.', { type: 'ruta-no-existe' }).toProblem(),
    ),
  );

  const docs = opts.docs ?? process.env.NODE_ENV !== 'production';
  if (docs) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: `API ${opts.service}`,
          version: opts.version ?? '0.1.0',
          description: opts.description,
        },
        components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
        security: [{ bearer: [] }],
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  app.get('/health', { schema: { hide: true } }, async () => ({ estado: 'vivo', servicio: opts.service }));
  app.get('/ready', { schema: { hide: true } }, async (_req, reply) => {
    if (!opts.pool) return { estado: 'lista', servicio: opts.service };
    const r = await checkReady(opts.pool);
    return reply.status(r.estado === 'lista' ? 200 : 503).send({ ...r, servicio: opts.service });
  });

  return app;
}

export type ServiceApp = Awaited<ReturnType<typeof buildServer>>;
