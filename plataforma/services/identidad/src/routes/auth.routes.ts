import type { FastifyReply, FastifyRequest } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  forbidden,
  requireAuth,
  tooManyRequests,
  type ServiceApp,
} from '@empresa/shared';
import type { AuthService, SessionTokens } from '../services/auth.service';
import type { Config } from '../config';
import { changePasswordBody, loginBody, meResponse, sessionResponse } from '../schemas';

export const REFRESH_COOKIE = 'rt';
const COOKIE_PATH = '/api/auth';

export async function authRoutes(app: ServiceApp, deps: { auth: AuthService; config: Config }) {
  const { auth, config } = deps;

  const setRefreshCookie = (reply: FastifyReply, s: SessionTokens) =>
    reply.setCookie(REFRESH_COOKIE, s.refreshToken, {
      httpOnly: true,
      secure: config.COOKIE_SECURE,
      sameSite: 'lax',
      path: COOKIE_PATH,
      expires: s.refreshExpira,
    });

  const clearRefreshCookie = (reply: FastifyReply) =>
    reply.clearCookie(REFRESH_COOKIE, {
      path: COOKIE_PATH,
      httpOnly: true,
      secure: config.COOKIE_SECURE,
      sameSite: 'lax',
    });

  /** refresh/logout dependen de la cookie: se exige un Origin permitido (defensa CSRF además de SameSite=Lax). */
  const checkOrigin = async (req: FastifyRequest) => {
    const origin = req.headers.origin;
    if (!origin || !config.allowedOrigins.includes(origin)) throw forbidden('Origen no permitido.');
  };

  const client = (req: FastifyRequest) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });
  const body = (s: SessionTokens) => ({
    accessToken: s.accessToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    usuario: s.usuario,
  });

  // preHandler: el cuerpo ya está parseado, así la clave puede incluir el usuario.
  await app.register(rateLimit, { global: false, hook: 'preHandler' });

  app.post(
    '/v1/auth/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Iniciar sesión',
        body: loginBody,
        response: { 200: sessionResponse },
        security: [],
      },
      config: {
        rateLimit: {
          max: config.LOGIN_RATE_LIMIT,
          timeWindow: '1 minute',
          // Por IP + usuario: frena fuerza bruta sin bloquear a toda una oficina detrás de la misma IP.
          keyGenerator: (req: FastifyRequest) => {
            const u = (req.body as { usuario?: unknown } | undefined)?.usuario;
            return `${req.ip}|${typeof u === 'string' ? u.trim().toLowerCase() : ''}`;
          },
          errorResponseBuilder: (_req: FastifyRequest, ctx: { ttl: number }) => {
            const secs = Math.max(1, Math.ceil(ctx.ttl / 1000));
            return tooManyRequests(`Demasiados intentos. Espere ${secs} segundos e intente de nuevo.`, secs);
          },
        },
      },
    },
    async (req, reply) => {
      const s = await auth.login(req.body.usuario, req.body.password, client(req));
      setRefreshCookie(reply, s);
      return body(s);
    },
  );

  app.post(
    '/v1/auth/refresh',
    {
      schema: {
        tags: ['auth'],
        summary: 'Renovar el token de acceso (rota el refresh token)',
        response: { 200: sessionResponse },
        security: [],
      },
      preHandler: checkOrigin,
    },
    async (req, reply) => {
      const token = req.cookies[REFRESH_COOKIE];
      try {
        const s = await auth.refresh(token ?? '', client(req));
        setRefreshCookie(reply, s);
        return body(s);
      } catch (e) {
        clearRefreshCookie(reply);
        throw e;
      }
    },
  );

  app.post(
    '/v1/auth/logout',
    {
      schema: { tags: ['auth'], summary: 'Cerrar sesión (revoca el refresh token)', security: [] },
      preHandler: checkOrigin,
    },
    async (req, reply) => {
      await auth.logout(req.cookies[REFRESH_COOKIE]);
      clearRefreshCookie(reply);
      return reply.status(204).send();
    },
  );

  app.get(
    '/v1/auth/me',
    {
      schema: { tags: ['auth'], summary: 'Usuario autenticado', response: { 200: meResponse } },
      onRequest: requireAuth(config.JWT_SECRET),
    },
    async (req) => auth.me(req.user!.idUsuario),
  );

  app.post(
    '/v1/auth/password',
    {
      schema: { tags: ['auth'], summary: 'Cambiar la contraseña propia', body: changePasswordBody },
      onRequest: requireAuth(config.JWT_SECRET),
    },
    async (req, reply) => {
      await auth.changeOwnPassword(
        req.user!.idUsuario,
        req.body.actual,
        req.body.nueva,
        req.cookies[REFRESH_COOKIE],
      );
      return reply.status(204).send();
    },
  );
}
