import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signAccessToken, type Rol } from '@empresa/shared';
import { buildGateway } from '../src/app';
import { loadConfig } from '../src/config';
import { armarDashboard } from '../src/bff';

const SECRET = 'j'.repeat(48);
const token = (rol: Rol) =>
  signAccessToken({ sub: '1', rol, id_empleado: 1, id_sede: 1, nombre: 'P', usuario: 'u1' }, SECRET);

const pagina = <T>(data: T[], total = data.length) => ({ data, total, fecha_corte: '2026-10-31' });

describe('armarDashboard', () => {
  it('toma el último periodo con datos hasta la fecha de corte y calcula la variación', () => {
    const d = armarDashboard({
      fechaCorte: '2026-10-31',
      ventas: pagina([
        { id_sede: 1, sede_nombre: 'Norte', periodo: '2026-09', total_pedidos: 2, total_vendido: '1000.00' },
        { id_sede: 2, sede_nombre: 'Sur', periodo: '2026-09', total_pedidos: 1, total_vendido: '1000.00' },
        { id_sede: 1, sede_nombre: 'Norte', periodo: '2026-10', total_pedidos: 3, total_vendido: '2500.10' },
        { id_sede: 1, sede_nombre: 'Norte', periodo: '2026-12', total_pedidos: 9, total_vendido: '9.00' },
      ]),
      corporativo: pagina([
        {
          id_sede: 1,
          sede_nombre: 'Norte',
          pedidos_pendientes: 2,
          cartera_pendiente: '0.10',
          total_facturado: '1',
        },
        {
          id_sede: 2,
          sede_nombre: 'Sur',
          pedidos_pendientes: 1,
          cartera_pendiente: '0.20',
          total_facturado: '1',
        },
      ]),
      alertas: pagina([], 7),
      pendientes: pagina([], 3),
      transito: pagina([
        { id_transferencia: 5, cantidad_enviada: 2 },
        { id_transferencia: 5, cantidad_enviada: 3 },
        { id_transferencia: 6, cantidad_enviada: 1 },
      ]),
    });
    expect(d.periodo).toBe('2026-10');
    expect(d.kpis.ventas_periodo).toEqual({
      periodo: '2026-10',
      total_vendido: '2500.10',
      variacion_pct: '25.0',
    });
    expect(d.kpis.cartera_pendiente).toBe('0.30'); // sin errores de coma flotante
    expect(d.kpis.transferencias_en_transito).toEqual({ transferencias: 2, unidades: 6 });
    expect(d.kpis.productos_en_alerta).toBe(7);
    expect(d.ventas_mensuales!.map((m) => m.periodo)).toEqual(['2026-09', '2026-10']);
    expect(d.ventas_por_sede).toEqual([
      { id_sede: 1, sede: 'Norte', total_vendido: '2500.10', total_pedidos: 3 },
    ]);
    expect(d.parcial).toEqual([]);
  });

  it('marca como parcial lo que no respondió', () => {
    const d = armarDashboard({
      fechaCorte: '2026-10-31',
      ventas: null,
      corporativo: null,
      alertas: pagina([], 1),
      pendientes: null,
      transito: null,
    });
    expect(d.kpis.ventas_periodo).toBeNull();
    expect(d.kpis.cartera_pendiente).toBeNull();
    expect(d.parcial).toContain('ventas-mensuales');
    expect(d.kpis.productos_en_alerta).toBe(1);
  });
});

describe('rutas BFF', () => {
  let gw: Awaited<ReturnType<typeof buildGateway>>;
  const llamadas: { url: string; auth?: string }[] = [];
  let caerVentasMensuales = false;
  let caerCatalogo = false;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      JWT_SECRET: SECRET,
      INTERNAL_SERVICE_TOKEN: 't'.repeat(32),
      CATALOGO_URL: 'http://catalogo.test',
      IDENTIDAD_URL: 'http://identidad.test',
      INVENTARIOS_URL: 'http://inventarios.test',
      COMPRAS_URL: 'http://compras.test',
      VENTAS_URL: 'http://ventas.test',
      REPORTES_URL: 'http://reportes.test',
    });
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get('authorization') ?? undefined;
      llamadas.push({ url, auth });
      if (url.includes('ventas-mensuales') && caerVentasMensuales) throw new Error('caído');
      if (url.startsWith('http://reportes.test/v1/')) return json(pagina([]));
      if (url === 'http://ventas.test/v1/pedidos/1/9')
        return json({ id_sede: 1, id_pedido: 9, id_cliente: 4, id_empleado: 2 });
      if (url.startsWith('http://ventas.test/'))
        return json({ title: 'No encontrado', detail: 'El pedido no existe.' }, 404);
      return json({}, 500);
    }) as typeof fetch;
    gw = await buildGateway(config, {
      audit: async () => {},
      wake: async () => {},
      bff: { fetch: fakeFetch },
    });
    // catálogo e identidad usan InternalClient (fetch global): se simulan aparte.
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://catalogo.test/internal/clientes/4')) {
        if (caerCatalogo) throw new Error('caído');
        return json({ id_cliente: 4, nombre_completo: 'Cliente 4' });
      }
      if (url.startsWith('http://identidad.test/internal/empleados/lookup'))
        return json([{ id_empleado: 2, nombre_completo: 'Vendedor 2' }]);
      return real(input, init);
    }) as typeof fetch;
  });
  afterAll(async () => {
    await gw?.close();
  });

  it('dashboard exige rol con lectura de reportes', async () => {
    expect((await gw.inject({ url: '/api/bff/dashboard' })).statusCode).toBe(401);
    const r = await gw.inject({
      url: '/api/bff/dashboard',
      headers: { authorization: `Bearer ${await token('VENDEDOR')}` },
    });
    expect(r.statusCode).toBe(403);
  });

  it('dashboard reenvía el token y degrada si una parte falla', async () => {
    const t = await token('GERENCIA');
    llamadas.length = 0;
    caerVentasMensuales = true;
    const r = await gw.inject({ url: '/api/bff/dashboard', headers: { authorization: `Bearer ${t}` } });
    caerVentasMensuales = false;
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.parcial).toEqual(['ventas-mensuales']);
    expect(b.ventas_mensuales).toBeNull();
    expect(b.fecha_corte).toBe('2026-10-31');
    expect(llamadas).toHaveLength(5);
    expect(llamadas.every((l) => l.auth === `Bearer ${t}`)).toBe(true);
  });

  it('pedido enriquecido con cliente y vendedor; null si catálogo cae', async () => {
    const h = { authorization: `Bearer ${await token('VENDEDOR')}` };
    const ok = (await gw.inject({ url: '/api/bff/pedidos/1/9', headers: h })).json();
    expect(ok.cliente_detalle.nombre_completo).toBe('Cliente 4');
    expect(ok.vendedor_detalle.nombre_completo).toBe('Vendedor 2');
    expect(ok.parcial).toEqual([]);
    caerCatalogo = true;
    const parcial = (await gw.inject({ url: '/api/bff/pedidos/1/9', headers: h })).json();
    caerCatalogo = false;
    expect(parcial.cliente_detalle).toBeNull();
    expect(parcial.parcial).toEqual(['catalogo']);
    const no = await gw.inject({ url: '/api/bff/pedidos/1/10', headers: h });
    expect(no.statusCode).toBe(404);
    expect((await gw.inject({ url: '/api/bff/pedidos/x/1', headers: h })).statusCode).toBe(400);
  });
});
