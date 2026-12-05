import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { signAccessToken, type Rol } from '@empresa/shared';
import { buildGateway } from '../src/app';
import { loadConfig } from '../src/config';
import { accionDe } from '../src/access';

const SECRET = 'j'.repeat(48);
const ORIGIN = 'http://localhost:5173';

const token = (rol: Rol, id_sede = 1, sub = '1') =>
  signAccessToken(
    { sub, rol, id_empleado: Number(sub), id_sede, nombre: 'Prueba', usuario: `user_${sub}` },
    SECRET,
  );

describe('gateway', () => {
  let upstream: FastifyInstance;
  let gw: Awaited<ReturnType<typeof buildGateway>>;
  const audits: { id_usuario: number; accion: string; objeto: string }[] = [];
  let wakes = 0;
  const seen: { url: string; headers: Record<string, unknown> }[] = [];

  beforeAll(async () => {
    upstream = Fastify();
    // Asistente simulado: SSE de más de 1 KB (el umbral de compresión del gateway).
    upstream.post('/v1/chat', async (req, reply) => {
      seen.push({ url: req.url, headers: req.headers });
      return reply
        .header('content-type', 'text/event-stream; charset=utf-8')
        .header('cache-control', 'no-cache, no-transform')
        .send(`event: delta\ndata: {"texto":"${'x'.repeat(3000)}"}\n\nevent: done\ndata: {}\n\n`);
    });
    upstream.all('/*', async (req) => {
      seen.push({ url: req.url, headers: req.headers });
      if (req.url.startsWith('/v1/lento')) await new Promise((r) => setTimeout(r, 1500));
      return { ok: true, url: req.url };
    });
    await upstream.listen({ port: 0, host: '127.0.0.1' });
    const addr = upstream.server.address();
    const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    const config = loadConfig({
      NODE_ENV: 'test',
      JWT_SECRET: SECRET,
      INTERNAL_SERVICE_TOKEN: 't'.repeat(32),
      CORS_ORIGIN: ORIGIN,
      CATALOGO_URL: base,
      IDENTIDAD_URL: base,
      INVENTARIOS_URL: base,
      COMPRAS_URL: base,
      VENTAS_URL: base,
      REPORTES_URL: 'http://127.0.0.1:1', // caído
      ASISTENTE_URL: base,
      UPSTREAM_TIMEOUT_MS: '500',
    });
    gw = await buildGateway(config, {
      audit: async (e) => {
        audits.push(e);
      },
      wake: async () => {
        wakes++;
      },
    });
  });

  afterAll(async () => {
    await gw?.close();
    await upstream?.close();
  });

  const call = async (method: 'GET' | 'POST' | 'PATCH', url: string, rol?: Rol, sede = 1) =>
    gw.inject({
      method,
      url,
      headers: rol ? { authorization: `Bearer ${await token(rol, sede)}` } : {},
      ...(method === 'GET' ? {} : { payload: {} }),
    });

  it('sin token → 401 RFC 7807', async () => {
    const r = await call('GET', '/api/catalogo/productos');
    expect(r.statusCode).toBe(401);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toMatchObject({ status: 401, instance: '/api/catalogo/productos' });
  });

  it('enruta /api/<servicio>/* → /v1/* y reenvía Authorization y x-request-id', async () => {
    const r = await gw.inject({
      method: 'GET',
      url: '/api/catalogo/productos?page=2',
      headers: { authorization: `Bearer ${await token('VENDEDOR')}`, 'x-request-id': 'prueba-req-12345' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().url).toBe('/v1/productos?page=2');
    expect(r.headers['x-request-id']).toBe('prueba-req-12345');
    const last = seen.at(-1)!;
    expect(last.headers['authorization']).toMatch(/^Bearer /);
    expect(last.headers['x-request-id']).toBe('prueba-req-12345');
  });

  it.each<[Rol, string, 'GET' | 'POST', number]>([
    ['VENDEDOR', '/api/ventas/pedidos', 'POST', 200],
    ['AUDITOR', '/api/ventas/pedidos', 'POST', 403],
    ['AUDITOR', '/api/ventas/pedidos', 'GET', 200],
    ['COMPRAS', '/api/inventarios/inventarios', 'GET', 403],
    ['INVENTARIO', '/api/inventarios/inventarios', 'GET', 200],
    ['VENDEDOR', '/api/inventarios/inventarios', 'GET', 403],
    ['VENDEDOR', '/api/identidad/auditoria', 'GET', 403],
    ['GERENCIA', '/api/identidad/auditoria', 'GET', 200],
    ['GERENCIA', '/api/catalogo/productos', 'POST', 403],
    ['ADMINISTRADOR', '/api/catalogo/productos', 'POST', 200],
    ['INVENTARIO', '/api/compras/ordenes', 'GET', 403],
  ])('matriz: %s %s %s → %i', async (rol, url, method, status) => {
    expect((await call(method, url, rol)).statusCode).toBe(status);
  });

  it('las rutas /internal/* no se publican', async () => {
    expect((await call('POST', '/api/inventarios/internal/movimientos', 'ADMINISTRADOR')).statusCode).toBe(
      404,
    );
    expect((await call('POST', '/api/auth/../internal/auditoria')).statusCode).toBe(404);
    expect(seen.some((s) => s.url.includes('internal'))).toBe(false);
  });

  it('nunca reenvía un x-service-token del cliente', async () => {
    await gw.inject({
      method: 'GET',
      url: '/api/catalogo/sedes',
      headers: { authorization: `Bearer ${await token('AUDITOR')}`, 'x-service-token': 'robado' },
    });
    expect(seen.at(-1)!.headers['x-service-token']).toBeUndefined();
  });

  it('audita escrituras y lecturas sensibles, no lecturas comunes', async () => {
    audits.length = 0;
    await call('GET', '/api/catalogo/productos', 'AUDITOR');
    await call('POST', '/api/ventas/pedidos/1/25/confirmar', 'VENDEDOR');
    await call('GET', '/api/identidad/auditoria?accion=LOGIN', 'AUDITOR');
    await call('POST', '/api/ventas/pedidos', 'AUDITOR'); // 403: no se audita
    await new Promise((r) => setTimeout(r, 20));
    expect(audits).toEqual([
      { id_usuario: 1, accion: 'UPDATE', objeto: 'ventas:/api/ventas/pedidos/1/25/confirmar' },
      { id_usuario: 1, accion: 'SELECT', objeto: 'identidad:/api/identidad/auditoria' },
    ]);
  });

  it('login exitoso despierta las bases en segundo plano', async () => {
    const before = wakes;
    const r = await gw.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { usuario: 'user_1', password: 'x' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().url).toBe('/v1/auth/login');
    await new Promise((res) => setTimeout(res, 20));
    expect(wakes).toBe(before + 1);
  });

  it('servicio caído → 503 problem+json; lento → 504', async () => {
    const down = await call('GET', '/api/reportes/corporativo', 'GERENCIA');
    expect(down.statusCode).toBe(503);
    expect(down.headers['content-type']).toContain('application/problem+json');
    const slow = await call('GET', '/api/catalogo/../lento', 'ADMINISTRADOR');
    expect([404, 504]).toContain(slow.statusCode);
    const slow2 = await gw.inject({
      method: 'GET',
      url: '/api/catalogo/lento',
      headers: { authorization: `Bearer ${await token('ADMINISTRADOR')}` },
    });
    expect(slow2.statusCode).toBe(504);
  });

  it('CORS solo para el origen del frontend, con credenciales', async () => {
    const ok = await gw.inject({
      method: 'OPTIONS',
      url: '/api/auth/refresh',
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
    });
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const bad = await gw.inject({
      method: 'OPTIONS',
      url: '/api/auth/refresh',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('cabeceras de seguridad (helmet)', async () => {
    const r = await gw.inject({ method: 'GET', url: '/health' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeDefined();
  });

  describe('/api/asistente', () => {
    const chat = { messages: [{ role: 'user', content: 'hola' }] };

    it('sin token → 401 y no llega al asistente', async () => {
      const antes = seen.length;
      const r = await gw.inject({ method: 'POST', url: '/api/asistente/chat', payload: chat });
      expect(r.statusCode).toBe(401);
      expect(r.headers['content-type']).toContain('application/problem+json');
      expect(seen.length).toBe(antes);
    });

    it('token con firma inválida → 401', async () => {
      const otro = await signAccessToken(
        { sub: '1', rol: 'ADMINISTRADOR', id_empleado: 1, id_sede: 1, nombre: 'X', usuario: 'x' },
        'otro-secreto-'.repeat(4),
      );
      const r = await gw.inject({
        method: 'POST',
        url: '/api/asistente/chat',
        headers: { authorization: `Bearer ${otro}` },
        payload: chat,
      });
      expect(r.statusCode).toBe(401);
    });

    it('rutas con internal, otras rutas y otros métodos → 404', async () => {
      const auth = { authorization: `Bearer ${await token('ADMINISTRADOR')}` };
      const antes = seen.length;
      for (const url of [
        '/api/asistente/internal/chat',
        '/api/asistente/../internal/x',
        '/api/asistente/otra',
      ])
        expect((await gw.inject({ method: 'POST', url, headers: auth, payload: chat })).statusCode).toBe(404);
      expect((await gw.inject({ method: 'GET', url: '/api/asistente/chat', headers: auth })).statusCode).toBe(
        404,
      );
      expect(seen.length).toBe(antes);
    });

    it('cualquier rol → /v1/chat con su JWT, sin x-service-token y sin compresión', async () => {
      audits.length = 0;
      for (const rol of ['VENDEDOR', 'INVENTARIO', 'COMPRAS', 'AUDITOR'] as Rol[]) {
        const r = await gw.inject({
          method: 'POST',
          url: '/api/asistente/chat',
          headers: {
            authorization: `Bearer ${await token(rol)}`,
            'accept-encoding': 'gzip, br',
            'x-service-token': 'robado',
          },
          payload: chat,
        });
        expect(r.statusCode).toBe(200);
        expect(r.headers['content-type']).toContain('text/event-stream');
        expect(r.headers['content-encoding']).toBeUndefined();
        expect(r.body).toContain('event: done');
        const last = seen.at(-1)!;
        expect(last.url).toBe('/v1/chat');
        expect(last.headers['authorization']).toMatch(/^Bearer /);
        expect(last.headers['x-service-token']).toBeUndefined();
      }
      await new Promise((res) => setTimeout(res, 20));
      expect(audits).toHaveLength(4);
      expect(audits[0]).toEqual({ id_usuario: 1, accion: 'SELECT', objeto: 'asistente:/chat' });
    });

    it('/api/estado incluye el asistente', async () => {
      const r = await gw.inject({ method: 'GET', url: '/api/estado' });
      expect(r.json().servicios).toHaveProperty('asistente');
    });
  });

  it('clasifica la acción auditada', () => {
    expect(accionDe('POST', '/api/ventas/pedidos')).toBe('INSERT');
    expect(accionDe('POST', '/api/ventas/pedidos/1/2/anular')).toBe('UPDATE');
    expect(accionDe('PATCH', '/api/catalogo/productos/3')).toBe('UPDATE');
    expect(accionDe('GET', '/api/reportes/corporativo')).toBe('SELECT');
  });
});
