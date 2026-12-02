// Pruebas de integración contra una base real (rama `test` de Neon o réplica local de los scripts).
// TEST_DATABASE_URL_IDENTIDAD: cadena con el rol svc_identidad (lo que usa el runtime).
// TEST_ADMIN_URL_IDENTIDAD:    cadena de neondb_owner, solo para preparar/limpiar datos de prueba.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createPool } from '@empresa/shared';

const DB = process.env.TEST_DATABASE_URL_IDENTIDAD;
const ADMIN = process.env.TEST_ADMIN_URL_IDENTIDAD;
const ORIGIN = 'http://localhost:5173';
const SERVICE_TOKEN = 's'.repeat(32);

const env = (extra: Record<string, string> = {}) =>
  loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL_IDENTIDAD: DB!,
    JWT_SECRET: 'j'.repeat(48),
    INTERNAL_SERVICE_TOKEN: SERVICE_TOKEN,
    ALLOWED_ORIGINS: ORIGIN,
    COOKIE_SECURE: 'true',
    LOGIN_RATE_LIMIT: '1000',
    ...extra,
  });

describe.skipIf(!DB || !ADMIN)('identidad (integración)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin: pg.Client;
  const sedesValidas = new Set([1, 2, 3, 4]);
  const pool = DB ? createPool({ connectionString: DB }) : undefined;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    await admin.query(
      `DELETE FROM auditoria_accesos WHERE id_usuario IN (SELECT id_usuario FROM usuarios WHERE nombre_usuario LIKE 'prueba\\_%')`,
    );
    await admin.query(
      `DELETE FROM app_refresh_tokens WHERE id_usuario IN (SELECT id_usuario FROM usuarios WHERE nombre_usuario LIKE 'prueba\\_%')`,
    );
    await admin.query(`DELETE FROM usuarios WHERE nombre_usuario LIKE 'prueba\\_%'`);
    await admin.query(`DELETE FROM empleados WHERE num_documento LIKE 'PRUEBA-%'`);
    app = await buildApp(env(), { pool, sedes: { existeSede: async (id) => sedesValidas.has(id) } });
  });

  afterAll(async () => {
    await admin?.query(`UPDATE usuarios SET estado = 'ACTIVO' WHERE nombre_usuario = 'user_20'`);
    await app?.close();
    await pool?.end();
    await admin?.end();
  });

  const login = (usuario: string, password = 'Pass_2026', ip = '10.0.0.1') =>
    app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { usuario, password },
      headers: { 'x-forwarded-for': ip },
    });
  const cookieOf = (res: { cookies: { name: string; value: string }[] }) =>
    res.cookies.find((c) => c.name === 'rt')?.value;
  const tokenOf = async (usuario: string) => (await login(usuario)).json().accessToken as string;
  const auditCount = async (objeto: string, usuario: string) =>
    Number(
      (
        await admin.query(
          `SELECT count(*) FROM auditoria_accesos a JOIN usuarios u USING (id_usuario) WHERE u.nombre_usuario = $1 AND a.objeto_consultado = $2`,
          [usuario, objeto],
        )
      ).rows[0].count,
    );

  it.each([
    ['user_1', 'ADMINISTRADOR', 1],
    ['user_2', 'GERENCIA', 1],
    ['user_3', 'COMPRAS', 1],
    ['user_4', 'VENDEDOR', 1],
    ['user_9', 'VENDEDOR', 2],
    ['user_6', 'AUDITOR', 2],
    ['user_7', 'INVENTARIO', 2],
  ])(
    'login de %s → rol %s, sede %i (rol de usuarios.rol, sede de empleados.id_sede)',
    async (u, rol, sede) => {
      const res = await login(u);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.usuario).toMatchObject({ nombre_usuario: u, rol, id_sede: sede });
      expect(res.body).not.toMatch(/password_hash|\$2a\$/);
      const c = res.cookies.find((x) => x.name === 'rt')!;
      expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/api/auth' });
      const payload = JSON.parse(Buffer.from(body.accessToken.split('.')[1], 'base64url').toString());
      expect(payload).toMatchObject({ rol, id_sede: sede, usuario: u });
      expect(payload.exp - payload.iat).toBe(900);
    },
  );

  it('contraseña incorrecta → 401 y queda auditado como LOGIN auth/login:FALLIDO', async () => {
    const before = await auditCount('auth/login:FALLIDO', 'user_5');
    const res = await login('user_5', 'otra-cosa');
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toMatchObject({
      status: 401,
      detail: 'Usuario o contraseña incorrectos.',
      instance: '/v1/auth/login',
    });
    expect(await auditCount('auth/login:FALLIDO', 'user_5')).toBe(before + 1);
  });

  it('usuario inexistente → mismo 401 y no escribe en auditoría', async () => {
    const before = Number((await admin.query('SELECT count(*) FROM auditoria_accesos')).rows[0].count);
    const res = await login('no_existe_123');
    expect(res.statusCode).toBe(401);
    expect(res.json().detail).toBe('Usuario o contraseña incorrectos.');
    expect(Number((await admin.query('SELECT count(*) FROM auditoria_accesos')).rows[0].count)).toBe(before);
  });

  it('usuario INACTIVO → 401 cuenta inactiva', async () => {
    await admin.query(`UPDATE usuarios SET estado = 'INACTIVO' WHERE nombre_usuario = 'user_20'`);
    const res = await login('user_20');
    expect(res.statusCode).toBe(401);
    expect(res.json().title).toBe('Cuenta inactiva');
    await admin.query(`UPDATE usuarios SET estado = 'ACTIVO' WHERE nombre_usuario = 'user_20'`);
  });

  it('rate-limit: el 6.º intento por IP+usuario en un minuto → 429 con Retry-After', async () => {
    const limited = await buildApp(env({ LOGIN_RATE_LIMIT: '5' }), {
      pool,
      sedes: { existeSede: async () => true },
    });
    try {
      const hit = () =>
        limited.inject({
          method: 'POST',
          url: '/v1/auth/login',
          payload: { usuario: 'user_14', password: 'mala' },
          headers: { 'x-forwarded-for': '10.9.9.9' },
        });
      for (let i = 0; i < 5; i++) expect((await hit()).statusCode).toBe(401);
      const r = await hit();
      expect(r.statusCode).toBe(429);
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
      // Otro usuario desde la misma IP no queda bloqueado
      const other = await limited.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { usuario: 'user_15', password: 'Pass_2026' },
        headers: { 'x-forwarded-for': '10.9.9.9' },
      });
      expect(other.statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });

  it('refresh rota el token; reutilizar el anterior revoca toda la familia', async () => {
    const l = await login('user_2');
    const rt1 = cookieOf(l)!;
    const r1 = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      cookies: { rt: rt1 },
      headers: { origin: ORIGIN },
    });
    expect(r1.statusCode).toBe(200);
    const rt2 = cookieOf(r1)!;
    expect(rt2).not.toBe(rt1);
    expect(r1.json().accessToken).toBeTruthy();

    const reuse = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      cookies: { rt: rt1 },
      headers: { origin: ORIGIN },
    });
    expect(reuse.statusCode).toBe(401);
    const after = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      cookies: { rt: rt2 },
      headers: { origin: ORIGIN },
    });
    expect(after.statusCode).toBe(401);
  });

  it('refresh exige un Origin permitido', async () => {
    const rt = cookieOf(await login('user_2'))!;
    expect((await app.inject({ method: 'POST', url: '/v1/auth/refresh', cookies: { rt } })).statusCode).toBe(
      403,
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/auth/refresh',
          cookies: { rt },
          headers: { origin: 'https://evil.example' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('logout invalida realmente el refresh token', async () => {
    const rt = cookieOf(await login('user_3'))!;
    const out = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      cookies: { rt },
      headers: { origin: ORIGIN },
    });
    expect(out.statusCode).toBe(204);
    const r = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      cookies: { rt },
      headers: { origin: ORIGIN },
    });
    expect(r.statusCode).toBe(401);
  });

  it('/auth/me con token válido; sin token o con token alterado → 401', async () => {
    const t = await tokenOf('user_7');
    const me = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${t}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      nombre_usuario: 'user_7',
      rol: 'INVENTARIO',
      id_sede: 2,
      cargo: 'Inventario',
    });
    expect((await app.inject({ method: 'GET', url: '/v1/auth/me' })).statusCode).toBe(401);
    const [h, p, s] = t.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), rol: 'ADMINISTRADOR' }),
    ).toString('base64url');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/auth/me',
          headers: { authorization: `Bearer ${h}.${forged}.${s}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it('auditoría: AUDITOR y GERENCIA leen con filtros; VENDEDOR → 403; sort fuera de lista blanca → 400', async () => {
    const aud = await tokenOf('user_6');
    const r = await app.inject({
      method: 'GET',
      url: '/v1/auditoria?accion=LOGIN&pageSize=5&sort=-fecha_hora',
      headers: { authorization: `Bearer ${aud}` },
    });
    expect(r.statusCode).toBe(200);
    const page = r.json();
    expect(page.data.length).toBeLessThanOrEqual(5);
    expect(page.total).toBeGreaterThan(0);
    expect(page.data.every((x: { accion: string }) => x.accion === 'LOGIN')).toBe(true);

    const hist = await app.inject({
      method: 'GET',
      url: '/v1/auditoria?desde=2026-10-01&hasta=2026-10-31&pageSize=200',
      headers: { authorization: `Bearer ${aud}` },
    });
    expect(hist.json().total).toBeGreaterThan(0);

    const vend = await tokenOf('user_4');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/auditoria',
          headers: { authorization: `Bearer ${vend}` },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/auditoria?sort=password_hash',
          headers: { authorization: `Bearer ${aud}` },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('POST /internal/auditoria exige x-service-token', async () => {
    const payload = { id_usuario: 1, accion: 'SELECT', objeto: 'reportes:/v1/reportes/corporativo' };
    expect((await app.inject({ method: 'POST', url: '/internal/auditoria', payload })).statusCode).toBe(403);
    const ok = await app.inject({
      method: 'POST',
      url: '/internal/auditoria',
      payload,
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    expect(ok.statusCode).toBe(201);
    const bad = await app.inject({
      method: 'POST',
      url: '/internal/auditoria',
      payload: { ...payload, id_usuario: 99999 },
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    expect(bad.statusCode).toBe(422);
  });

  it('POST /internal/empleados/lookup devuelve solo datos públicos y exige token', async () => {
    const payload = { ids: [3, 7, 99999] };
    expect(
      (await app.inject({ method: 'POST', url: '/internal/empleados/lookup', payload })).statusCode,
    ).toBe(403);
    const r = await app.inject({
      method: 'POST',
      url: '/internal/empleados/lookup',
      payload,
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    expect(r.statusCode).toBe(200);
    const rows = r.json();
    expect(rows.map((e: { id_empleado: number }) => e.id_empleado)).toEqual([3, 7]);
    expect(Object.keys(rows[0]).sort()).toEqual([
      'cargo',
      'estado',
      'id_empleado',
      'id_sede',
      'nombre_completo',
    ]);
  });

  it('ninguna respuesta de usuarios contiene password_hash; GERENCIA lee pero no escribe', async () => {
    const ger = await tokenOf('user_2');
    const list = await app.inject({
      method: 'GET',
      url: '/v1/usuarios?pageSize=50',
      headers: { authorization: `Bearer ${ger}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBeGreaterThanOrEqual(20);
    expect(list.body).not.toMatch(/password|\$2a\$/);
    const one = await app.inject({
      method: 'GET',
      url: '/v1/usuarios/1',
      headers: { authorization: `Bearer ${ger}` },
    });
    expect(one.body).not.toMatch(/password|\$2a\$/);
    const w = await app.inject({
      method: 'PATCH',
      url: '/v1/usuarios/5',
      payload: { estado: 'INACTIVO' },
      headers: { authorization: `Bearer ${ger}` },
    });
    expect(w.statusCode).toBe(403);
  });

  it('ADMINISTRADOR crea empleado (valida sede vía catálogo) y usuario con política de contraseña', async () => {
    const adm = await tokenOf('user_1');
    const H = { authorization: `Bearer ${adm}` };
    const base = {
      num_documento: 'PRUEBA-001',
      nombre_completo: 'Empleado de Prueba',
      cargo: 'Vendedor',
      correo: 'prueba.001@empresa.com',
    };
    const sinSede = await app.inject({
      method: 'POST',
      url: '/v1/empleados',
      payload: { ...base, id_sede: 9 },
      headers: H,
    });
    expect(sinSede.statusCode).toBe(422);
    const emp = await app.inject({
      method: 'POST',
      url: '/v1/empleados',
      payload: { ...base, id_sede: 3 },
      headers: H,
    });
    expect(emp.statusCode).toBe(201);
    const idEmp = emp.json().id_empleado;
    const dup = await app.inject({
      method: 'POST',
      url: '/v1/empleados',
      payload: { ...base, id_sede: 3 },
      headers: H,
    });
    expect(dup.statusCode).toBe(409);

    const debil = await app.inject({
      method: 'POST',
      url: '/v1/usuarios',
      payload: { id_empleado: idEmp, nombre_usuario: 'prueba_001', password: 'corta', rol: 'VENDEDOR' },
      headers: H,
    });
    expect(debil.statusCode).toBe(422);
    const u = await app.inject({
      method: 'POST',
      url: '/v1/usuarios',
      payload: {
        id_empleado: idEmp,
        nombre_usuario: 'prueba_001',
        password: 'Segura2026xy',
        rol: 'VENDEDOR',
      },
      headers: H,
    });
    expect(u.statusCode).toBe(201);
    expect(u.body).not.toMatch(/password/);
    const hash = (await admin.query(`SELECT password_hash FROM usuarios WHERE nombre_usuario = 'prueba_001'`))
      .rows[0].password_hash;
    expect(hash.startsWith('$2a$10$')).toBe(true);

    const l = await login('prueba_001', 'Segura2026xy');
    expect(l.statusCode).toBe(200);
    expect(l.json().usuario).toMatchObject({ rol: 'VENDEDOR', id_sede: 3 });

    // Cambio de contraseña propio
    const t = l.json().accessToken;
    const mal = await app.inject({
      method: 'POST',
      url: '/v1/auth/password',
      payload: { actual: 'x', nueva: 'OtraSegura2026' },
      headers: { authorization: `Bearer ${t}` },
    });
    expect(mal.statusCode).toBe(422);
    const ok = await app.inject({
      method: 'POST',
      url: '/v1/auth/password',
      payload: { actual: 'Segura2026xy', nueva: 'OtraSegura2026' },
      headers: { authorization: `Bearer ${t}` },
    });
    expect(ok.statusCode).toBe(204);
    expect((await login('prueba_001', 'OtraSegura2026')).statusCode).toBe(200);

    // Inactivar el usuario revoca sus sesiones
    const rt = cookieOf(await login('prueba_001', 'OtraSegura2026'))!;
    const inact = await app.inject({
      method: 'PATCH',
      url: `/v1/usuarios/${u.json().id_usuario}`,
      payload: { estado: 'INACTIVO' },
      headers: H,
    });
    expect(inact.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/auth/refresh',
          cookies: { rt },
          headers: { origin: ORIGIN },
        })
      ).statusCode,
    ).toBe(401);

    // El administrador no puede inactivarse a sí mismo
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/v1/usuarios/1',
          payload: { estado: 'INACTIVO' },
          headers: H,
        })
      ).statusCode,
    ).toBe(409);
  });

  it('/health y /ready', async () => {
    expect((await app.inject({ method: 'GET', url: '/health' })).json()).toMatchObject({ estado: 'vivo' });
    expect((await app.inject({ method: 'GET', url: '/ready' })).json()).toMatchObject({ estado: 'lista' });
  });
});
