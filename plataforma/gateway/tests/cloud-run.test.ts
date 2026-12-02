// Gateway en Cloud Run: solo atiende tráfico de Caddy (X-Edge-Secret) y llama a los servicios con IAM.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { limpiarCacheCloudRun, signAccessToken } from '@empresa/shared';
import { buildGateway } from '../src/app';
import { loadConfig } from '../src/config';

const SECRET = 'j'.repeat(48);
const EDGE = 'e'.repeat(40);

describe('gateway en Cloud Run', () => {
  let upstream: FastifyInstance;
  let gw: Awaited<ReturnType<typeof buildGateway>>;
  const seen: Record<string, unknown>[] = [];

  beforeAll(async () => {
    upstream = Fastify();
    upstream.all('/*', async (req) => {
      seen.push(req.headers);
      return { ok: true };
    });
    await upstream.listen({ port: 0, host: '127.0.0.1' });
    const addr = upstream.server.address();
    const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    gw = await buildGateway(
      loadConfig({
        NODE_ENV: 'test',
        JWT_SECRET: SECRET,
        INTERNAL_SERVICE_TOKEN: 't'.repeat(32),
        EDGE_SECRET: EDGE,
        CATALOGO_URL: base,
        IDENTIDAD_URL: base,
        INVENTARIOS_URL: base,
        COMPRAS_URL: base,
        VENTAS_URL: base,
        REPORTES_URL: base,
      }),
      { audit: async () => undefined, wake: async () => undefined },
    );
  });

  afterAll(async () => {
    await gw?.close();
    await upstream?.close();
  });

  afterEach(() => {
    delete process.env.CLOUD_RUN_AUTH;
    vi.unstubAllGlobals();
    limpiarCacheCloudRun();
    seen.length = 0;
  });

  const bearer = async () =>
    `Bearer ${await signAccessToken(
      { sub: '1', rol: 'ADMINISTRADOR', id_empleado: 1, id_sede: 1, nombre: 'Prueba', usuario: 'user_1' },
      SECRET,
    )}`;

  it('sin X-Edge-Secret (o con uno incorrecto) responde 404 y no llega al servicio', async () => {
    const sin = await gw.inject({ method: 'GET', url: '/api/catalogo/productos' });
    const mal = await gw.inject({
      method: 'GET',
      url: '/api/catalogo/productos',
      headers: { 'x-edge-secret': 'x'.repeat(40) },
    });
    expect(sin.statusCode).toBe(404);
    expect(mal.statusCode).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it('con X-Edge-Secret enruta, y no reenvía credenciales internas enviadas por el cliente', async () => {
    const r = await gw.inject({
      method: 'GET',
      url: '/api/catalogo/productos',
      headers: {
        authorization: await bearer(),
        'x-edge-secret': EDGE,
        'x-serverless-authorization': 'Bearer falso',
        'x-service-token': 'falso',
      },
    });
    expect(r.statusCode).toBe(200);
    expect(seen[0]).not.toHaveProperty('x-edge-secret');
    expect(seen[0]).not.toHaveProperty('x-serverless-authorization');
    expect(seen[0]).not.toHaveProperty('x-service-token');
  });

  it('con CLOUD_RUN_AUTH=true agrega el token de identidad del servicio destino', async () => {
    process.env.CLOUD_RUN_AUTH = 'true';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('token-de-google')),
    );
    const r = await gw.inject({
      method: 'GET',
      url: '/api/catalogo/productos',
      headers: { authorization: await bearer(), 'x-edge-secret': EDGE },
    });
    expect(r.statusCode).toBe(200);
    expect(seen[0]?.['x-serverless-authorization']).toBe('Bearer token-de-google');
    expect(seen[0]?.authorization).toMatch(/^Bearer ey/);
  });
});
