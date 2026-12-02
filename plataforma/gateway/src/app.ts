// API gateway: único punto público. Verifica JWT, aplica la matriz de roles, CORS, rate-limit,
// helmet, compresión, x-request-id, auditoría y enruta /api/<servicio>/* → <servicio>/v1/*.
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import proxy, { type FastifyHttpProxyOptions } from '@fastify/http-proxy';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  AppError,
  DOMINIOS,
  InternalClient,
  bearer,
  buildServer,
  forbidden,
  tooManyRequests,
  unauthorized,
  verifyAccessToken,
  type Dominio,
} from '@empresa/shared';
import type { Config } from './config';
import { accionDe, autorizado, debeAuditar, objetoAuditado } from './access';
import { bffRoutes, type BffDeps } from './bff';

export interface GatewayDeps {
  /** Inyectable en pruebas. */
  audit?: (entry: { id_usuario: number; accion: string; objeto: string }, requestId: string) => Promise<void>;
  wake?: () => Promise<void>;
  bff?: BffDeps;
}

export async function buildGateway(config: Config, deps: GatewayDeps = {}) {
  const app = await buildServer({
    service: 'gateway',
    trustProxy: config.trustProxy,
    docs: false,
    bodyLimit: 512 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key', 'x-request-id'],
    exposedHeaders: ['x-request-id', 'retry-after'],
    maxAge: 600,
  });
  await app.register(compress, { global: true, threshold: 1024 });
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => {
      const secs = Math.max(1, Math.ceil(ctx.ttl / 1000));
      return tooManyRequests(`Demasiadas solicitudes. Espere ${secs} segundos.`, secs);
    },
  });

  const identidad = new InternalClient({
    baseUrl: config.upstreams.identidad,
    serviceToken: config.INTERNAL_SERVICE_TOKEN,
    service: 'identidad',
    timeoutMs: 3_000,
  });

  const audit =
    deps.audit ??
    (async (entry, requestId) => {
      await identidad.post('/internal/auditoria', entry, { requestId });
    });

  // Neon suspende el cómputo tras 5 min: al iniciar sesión se despiertan todas las bases en segundo plano.
  const wake =
    deps.wake ??
    (async () => {
      await Promise.allSettled(
        DOMINIOS.map((d) => fetch(`${config.upstreams[d]}/ready`, { signal: AbortSignal.timeout(20_000) })),
      );
    });

  // ---------- autorización y auditoría por dominio ----------
  const guard = (dominio: Dominio) => async (req: FastifyRequest) => {
    if (/(^|\/)internal(\/|$)/i.test(req.url)) throw new AppError(404, 'No encontrado', 'La ruta no existe.');
    const token = bearer(req);
    if (!token) throw unauthorized();
    req.user = await verifyAccessToken(token, config.JWT_SECRET);
    if (!autorizado(req.user, dominio, req.method)) throw forbidden();
  };

  const auditHook = (dominio: Dominio) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user || reply.statusCode >= 400 || !debeAuditar(dominio, req.method)) return;
    const entry = {
      id_usuario: req.user.idUsuario,
      accion: accionDe(req.method, req.url),
      objeto: objetoAuditado(dominio, req.url),
    };
    // Sin bloquear la respuesta; un fallo de auditoría queda en el log.
    audit(entry, req.id).catch((e) =>
      req.log.warn({ err: { message: (e as Error).message } }, 'no se pudo auditar'),
    );
  };

  const replyOptions: FastifyHttpProxyOptions['replyOptions'] = {
    rewriteRequestHeaders: (req, headers) => {
      const { 'x-service-token': _drop, ...rest } = headers;
      return {
        ...rest,
        'x-request-id': req.id,
        'x-forwarded-for': req.ip,
        'x-forwarded-proto': req.protocol,
      };
    },
    onError: (reply, { error }) => {
      const e = error as Error & { code?: string; statusCode?: number };
      const timeout =
        e.code === 'UND_ERR_HEADERS_TIMEOUT' || e.code === 'UND_ERR_BODY_TIMEOUT' || e.statusCode === 504;
      const problem = (
        timeout
          ? new AppError(
              504,
              'Tiempo de espera agotado',
              'El servicio tardó demasiado en responder. Intente de nuevo.',
              { type: 'tiempo-agotado' },
            )
          : new AppError(503, 'Servicio no disponible', 'El servicio no está disponible en este momento.', {
              type: 'servicio-no-disponible',
            })
      ).toProblem(reply.request.url.split('?')[0]);
      void reply
        .status(problem.status)
        .header('content-type', 'application/problem+json; charset=utf-8')
        .send(problem);
    },
  };

  const timeoutFor = (d: Dominio) =>
    d === 'reportes' ? config.REPORTES_TIMEOUT_MS : config.UPSTREAM_TIMEOUT_MS;

  // /api/auth/* → identidad /v1/auth/* (sin JWT: login, refresh y logout usan credenciales o la cookie)
  const registerProxy = (opts: FastifyHttpProxyOptions) => app.register(proxy, opts);

  await registerProxy({
    upstream: config.upstreams.identidad,
    prefix: '/api/auth',
    rewritePrefix: '/v1/auth',
    undici: {
      headersTimeout: config.UPSTREAM_TIMEOUT_MS + 10_000,
      bodyTimeout: config.UPSTREAM_TIMEOUT_MS + 10_000,
    },
    replyOptions,
    preHandler: async (req) => {
      if (/(^|\/)internal(\/|$)/i.test(req.url))
        throw new AppError(404, 'No encontrado', 'La ruta no existe.');
    },
  });

  for (const dominio of DOMINIOS) {
    await registerProxy({
      upstream: config.upstreams[dominio],
      prefix: `/api/${dominio}`,
      rewritePrefix: '/v1',
      undici: { headersTimeout: timeoutFor(dominio), bodyTimeout: timeoutFor(dominio) },
      replyOptions,
      preHandler: guard(dominio),
    });
    app.addHook('onResponse', async (req, reply) => {
      if (req.url.startsWith(`/api/${dominio}/`) || req.url === `/api/${dominio}`)
        await auditHook(dominio)(req, reply);
    });
  }

  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'POST' && req.url.split('?')[0] === '/api/auth/login' && reply.statusCode === 200) {
      wake().catch(() => undefined);
    }
  });

  // BFF: tablero y detalle de pedido compuestos desde varios servicios.
  await bffRoutes(app, config, deps.bff);

  // Estado agregado (para el health check del despliegue).
  app.get('/api/estado', async () => {
    const results = await Promise.all(
      DOMINIOS.map(async (d) => {
        try {
          const r = await fetch(`${config.upstreams[d]}/ready`, {
            signal: AbortSignal.timeout(timeoutFor(d)),
          });
          const body = (await r.json().catch(() => ({}))) as { estado?: string };
          return [d, body.estado ?? (r.ok ? 'lista' : 'caida')] as const;
        } catch {
          return [d, 'sin-respuesta'] as const;
        }
      }),
    );
    return { gateway: 'vivo', servicios: Object.fromEntries(results) };
  });

  return app;
}
