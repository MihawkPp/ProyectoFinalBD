// API gateway: único punto público. Verifica JWT, aplica la matriz de roles, CORS, rate-limit,
// helmet, compresión, x-request-id, auditoría y enruta /api/<servicio>/* → <servicio>/v1/*.
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import proxy, { type FastifyHttpProxyOptions } from '@fastify/http-proxy';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  AppError,
  CABECERA_CLOUD_RUN,
  DOMINIOS,
  InternalClient,
  bearer,
  cabecerasCloudRun,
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

  // En Cloud Run el gateway tiene URL pública, pero solo atiende lo que llega a través de Caddy (web),
  // que agrega X-Edge-Secret. Así nadie se salta la web ni falsifica X-Forwarded-For (rate-limit y
  // bloqueo de login usan la IP). Sin EDGE_SECRET (local, docker compose) no se exige.
  if (config.EDGE_SECRET) {
    const esperado = Buffer.from(config.EDGE_SECRET);
    app.addHook('onRequest', async (req) => {
      const v = req.headers['x-edge-secret'];
      const dado = Buffer.from(typeof v === 'string' ? v : '');
      if (dado.length !== esperado.length || !timingSafeEqual(dado, esperado))
        throw new AppError(404, 'No encontrado', 'La ruta no existe.');
    });
  }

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
        DOMINIOS.map(async (d) =>
          fetch(`${config.upstreams[d]}/ready`, {
            headers: await cabecerasCloudRun(config.upstreams[d]),
            signal: AbortSignal.timeout(20_000),
          }),
        ),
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

  const auditar = (req: FastifyRequest, accion: string, objeto: string) => {
    if (!req.user) return;
    // Sin bloquear la respuesta; un fallo de auditoría queda en el log.
    audit({ id_usuario: req.user.idUsuario, accion, objeto }, req.id).catch((e) =>
      req.log.warn({ err: { message: (e as Error).message } }, 'no se pudo auditar'),
    );
  };

  const auditHook = (dominio: Dominio) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user || reply.statusCode >= 400 || !debeAuditar(dominio, req.method)) return;
    auditar(req, accionDe(req.method, req.url), objetoAuditado(dominio, req.url));
  };

  // Token de Cloud Run del servicio destino, obtenido en el preHandler (rewriteRequestHeaders es síncrono).
  const iamPorPeticion = new WeakMap<FastifyRequest, Record<string, string>>();
  const conIam =
    (upstream: string, antes: (req: FastifyRequest) => Promise<void>) => async (req: FastifyRequest) => {
      await antes(req);
      try {
        iamPorPeticion.set(req, await cabecerasCloudRun(upstream));
      } catch (e) {
        req.log.warn({ err: { message: (e as Error).message } }, 'sin token de Cloud Run');
        throw new AppError(503, 'Servicio no disponible', 'El servicio no está disponible en este momento.', {
          type: 'servicio-no-disponible',
        });
      }
    };

  const replyOptions: FastifyHttpProxyOptions['replyOptions'] = {
    rewriteRequestHeaders: (req, headers) => {
      // Nunca se reenvían credenciales internas que venga mandando el cliente.
      const {
        'x-service-token': _token,
        'x-edge-secret': _edge,
        [CABECERA_CLOUD_RUN]: _iam,
        ...rest
      } = headers;
      return {
        ...rest,
        ...iamPorPeticion.get(req as FastifyRequest),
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
    preHandler: conIam(config.upstreams.identidad, async (req) => {
      if (/(^|\/)internal(\/|$)/i.test(req.url))
        throw new AppError(404, 'No encontrado', 'La ruta no existe.');
    }),
  });

  for (const dominio of DOMINIOS) {
    await registerProxy({
      upstream: config.upstreams[dominio],
      prefix: `/api/${dominio}`,
      rewritePrefix: '/v1',
      undici: { headersTimeout: timeoutFor(dominio), bodyTimeout: timeoutFor(dominio) },
      replyOptions,
      preHandler: conIam(config.upstreams[dominio], guard(dominio)),
    });
    app.addHook('onResponse', async (req, reply) => {
      if (req.url.startsWith(`/api/${dominio}/`) || req.url === `/api/${dominio}`)
        await auditHook(dominio)(req, reply);
    });
  }

  // /api/asistente/chat → asistente /v1/chat. Registrado aparte (como /api/auth): el asistente no es un dominio
  // de la matriz (un POST contaría como escritura y lo vería el menú). Cualquier rol autenticado; los permisos
  // de los datos los aplican el asistente y cada servicio con el JWT del usuario.
  // Sin compresión (SSE: cada evento debe salir en cuanto se escribe) y con su propio tiempo límite.
  const RUTA_ASISTENTE = '/api/asistente/chat';
  const guardAsistente = async (req: FastifyRequest) => {
    if (/(^|\/)internal(\/|$)/i.test(req.url) || req.url.split('?')[0] !== RUTA_ASISTENTE)
      throw new AppError(404, 'No encontrado', 'La ruta no existe.');
    const token = bearer(req);
    if (!token) throw unauthorized();
    req.user = await verifyAccessToken(token, config.JWT_SECRET);
    req.headers['x-no-compression'] = '1';
  };
  await registerProxy({
    upstream: config.ASISTENTE_URL,
    prefix: '/api/asistente',
    rewritePrefix: '/v1',
    httpMethods: ['POST'],
    undici: { headersTimeout: config.ASISTENTE_TIMEOUT_MS, bodyTimeout: config.ASISTENTE_TIMEOUT_MS },
    replyOptions,
    preHandler: conIam(config.ASISTENTE_URL, guardAsistente),
  });
  // Una entrada por mensaje (las consultas de las herramientas van directo a los servicios y no pasan por aquí).
  app.addHook('onResponse', async (req, reply) => {
    if (req.url.split('?')[0] === RUTA_ASISTENTE && reply.statusCode < 400)
      auditar(req, 'SELECT', 'asistente:/chat');
  });

  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'POST' && req.url.split('?')[0] === '/api/auth/login' && reply.statusCode === 200) {
      wake().catch(() => undefined);
    }
  });

  // BFF: tablero y detalle de pedido compuestos desde varios servicios.
  await bffRoutes(app, config, deps.bff);

  // Estado agregado (para el health check del despliegue).
  app.get('/api/estado', async () => {
    const destinos: [string, string, number][] = [
      ...DOMINIOS.map((d): [string, string, number] => [d, config.upstreams[d], timeoutFor(d)]),
      ['asistente', config.ASISTENTE_URL, config.UPSTREAM_TIMEOUT_MS],
    ];
    const results = await Promise.all(
      destinos.map(async ([d, url, ms]) => {
        try {
          const r = await fetch(`${url}/ready`, {
            headers: await cabecerasCloudRun(url),
            signal: AbortSignal.timeout(ms),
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
