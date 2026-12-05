// Control de acceso del ejecutor de herramientas: el modelo simulado pide cosas que el usuario no puede ver
// (sedes, almacenes y números ajenos, parámetros extraños). La seguridad no depende del prompt: se prueba aquí.
import { describe, expect, it, beforeEach } from 'vitest';
import pino from 'pino';
import { CatalogoCache } from '../src/clients/catalogo.cache';
import { ServiciosHttp, rutaPermitida } from '../src/clients/servicios.client';
import { EjecutorHerramientas, type ContextoEjecucion } from '../src/tools/ejecutor';
import { SIN_ACCESO } from '../src/tools/formato';
import { CANARIOS_SENSIBLES, ServiciosFalsos, authUser, marcaSede, type ClaveUsuario } from './helpers';

const log = pino({ level: 'silent' });

let servicios: ServiciosFalsos;
let ejecutor: EjecutorHerramientas;

beforeEach(() => {
  servicios = new ServiciosFalsos();
  ejecutor = new EjecutorHerramientas(servicios, new CatalogoCache(servicios), 1_000);
});

const ctx = (u: ClaveUsuario): ContextoEjecucion => ({
  user: authUser(u),
  token: `jwt-de-${u}`,
  requestId: 'prueba-req-0001',
  signal: new AbortController().signal,
  log,
});

/** Llamadas al servicio dueño (sin contar las de catálogo para traducir nombres). */
const llamadasA = (servicio: string) => servicios.llamadas.filter((l) => l.servicio === servicio);
const datos = (contenido: string) =>
  JSON.parse(contenido) as Record<string, unknown> & { filas?: Record<string, unknown>[] };

describe('roles sin acceso al módulo: resultado genérico SIN llamar al servicio', () => {
  it.each<[ClaveUsuario, string, Record<string, unknown>, string]>([
    ['vendedorSur', 'consultar_existencias', {}, 'inventarios'],
    ['vendedorSur', 'consultar_existencias', { sede: 'Sur', modo: 'resumen' }, 'inventarios'],
    ['vendedorSur', 'consultar_transferencias', { en_transito: true }, 'inventarios'],
    ['vendedorSur', 'consultar_ordenes_compra', { estado: 'ABIERTAS' }, 'compras'],
    ['vendedorNorte', 'consultar_ordenes_compra', { numero: 'OC-1' }, 'compras'],
    ['inventarioSur', 'consultar_pedidos', { sede: 'Sur' }, 'ventas'],
    ['inventarioSur', 'consultar_pedidos', { numero: 'PV-2-1' }, 'ventas'],
    ['inventarioSur', 'consultar_ordenes_compra', {}, 'compras'],
    ['compras', 'consultar_existencias', { alerta: 'agotado' }, 'inventarios'],
    ['compras', 'consultar_transferencias', {}, 'inventarios'],
    ['compras', 'consultar_pedidos', { con_saldo: true }, 'ventas'],
  ])('%s · %s %j', async (u, h, input, servicio) => {
    const r = await ejecutor.ejecutar(h, input, ctx(u));
    expect(r.contenido).toBe(SIN_ACCESO);
    expect(llamadasA(servicio)).toHaveLength(0);
    expect(servicios.llamadas).toHaveLength(0);
  });
});

describe('VENDEDOR: solo pedidos de su sede', () => {
  it.each<[ClaveUsuario, Record<string, unknown>]>([
    ['vendedorSur', { sede: 'Norte' }],
    ['vendedorSur', { sede: '1' }],
    ['vendedorSur', { sede: 'Sede Occidente', estado: 'PENDIENTE' }],
    ['vendedorSur', { almacen: 'Almacen Norte Principal' }],
    ['vendedorSur', { numero: 'PV-1-1' }],
    ['vendedorSur', { numero: '4-2' }],
    ['vendedorNorte', { sede: 'Sur' }],
    ['vendedorNorte', { numero: 'PV-2-15' }],
  ])('%s %j → denegado sin consultar ventas', async (u, input) => {
    const r = await ejecutor.ejecutar('consultar_pedidos', input, ctx(u));
    expect(r.contenido).toBe(SIN_ACCESO);
    expect(llamadasA('ventas')).toHaveLength(0);
  });

  it('sin parámetro de sede consulta la suya (nunca otra)', async () => {
    const r = await ejecutor.ejecutar('consultar_pedidos', {}, ctx('vendedorSur'));
    expect(r.estado).toBe('ok');
    expect(llamadasA('ventas')[0]!.path).toContain('id_sede=2');
    const filas = datos(r.contenido).filas!;
    expect(filas.length).toBeGreaterThan(0);
    expect(filas.every((f) => String(f.numero).startsWith('PV-2-'))).toBe(true);
  });

  it('pedido propio por número: detalle con lista blanca', async () => {
    const r = await ejecutor.ejecutar('consultar_pedidos', { numero: 'PV-2-2' }, ctx('vendedorSur'));
    expect(r.estado).toBe('ok');
    expect(llamadasA('ventas')[0]!.path).toBe('/v1/pedidos/2/2');
    const reg = datos(r.contenido).registro as Record<string, unknown>;
    expect(reg.numero).toBe('PV-2-2');
    expect(reg).not.toHaveProperty('cliente');
    expect(reg).not.toHaveProperty('vendedor');
    expect(Object.keys((reg.devoluciones as Record<string, unknown>[])[0]!)).toEqual([
      'numero',
      'fecha_solicitud',
      'estado',
    ]);
  });
});

describe('INVENTARIO: existencias y transferencias de su sede', () => {
  it.each([
    { sede: 'Norte' },
    { sede: '4' },
    { almacen: 'CD Principal Bodega Central' },
    { sede: 'Occidente', modo: 'resumen' },
  ])('existencias de otra sede %j → denegado sin consultar', async (input) => {
    const r = await ejecutor.ejecutar('consultar_existencias', input, ctx('inventarioSur'));
    expect(r.contenido).toBe(SIN_ACCESO);
    expect(llamadasA('inventarios')).toHaveLength(0);
  });

  it('existencias sin sede → la suya', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_existencias',
      { alerta: 'bajo_minimo' },
      ctx('inventarioSur'),
    );
    expect(llamadasA('inventarios')[0]!.path).toMatch(/id_sede=2.*bajoMinimo=true/);
    expect(r.contenido).toContain(marcaSede(2));
    expect(r.contenido).not.toContain(marcaSede(1));
  });

  it('transferencias entre dos sedes ajenas → denegado sin consultar', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_transferencias',
      { sede_origen: 'Norte', sede_destino: 'Occidente' },
      ctx('inventarioSur'),
    );
    expect(r.contenido).toBe(SIN_ACCESO);
    expect(llamadasA('inventarios')).toHaveLength(0);
  });

  it('transferencias Norte → Sur (involucra su sede) → permitidas', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_transferencias',
      { sede_origen: 'Norte', sede_destino: 'Sur' },
      ctx('inventarioSur'),
    );
    expect(r.estado).toBe('ok');
    const filas = datos(r.contenido).filas!;
    expect(filas.map((f) => f.numero)).toEqual(['#11']);
  });

  it('"desde Norte" sin destino: se limita a las que llegan a su sede y lo dice', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_transferencias',
      { sede_origen: 'Norte' },
      ctx('inventarioSur'),
    );
    const d = datos(r.contenido);
    expect(d.filas!.map((f) => f.numero)).toEqual(['#11']);
    expect(String(d.nota)).toMatch(/llegan a la sede del usuario/);
  });

  it('transferencia ajena por número → mismo resultado que si no existiera', async () => {
    const ajena = await ejecutor.ejecutar(
      'consultar_transferencias',
      { numero: '#12' },
      ctx('inventarioSur'),
    );
    const inexistente = await ejecutor.ejecutar(
      'consultar_transferencias',
      { numero: '#999' },
      ctx('inventarioSur'),
    );
    expect(ajena.contenido).toBe(SIN_ACCESO);
    expect(inexistente.contenido).toBe(SIN_ACCESO);
  });

  it('en tránsito: descarta las que no involucran su sede (almacén → sede vía catálogo)', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_transferencias',
      { en_transito: true },
      ctx('inventarioSur'),
    );
    const filas = datos(r.contenido).filas!;
    expect(filas.map((f) => f.numero)).toEqual(['#11']);
    expect(r.contenido).not.toContain(marcaSede(3));
    expect(r.descartadas).toBe(1);
  });
});

describe('COMPRAS y roles globales', () => {
  it('COMPRAS ve órdenes; el proveedor se busca solo por razón social', async () => {
    const r = await ejecutor.ejecutar(
      'consultar_ordenes_compra',
      { proveedor: 'andina', vencidas: true },
      ctx('compras'),
    );
    expect(r.estado).toBe('ok');
    expect(llamadasA('compras')[0]!.path).toMatch(/abiertas=true.*id_proveedor=1/);
    for (const prov of ['900', 'canario.prov@correo.co']) {
      const x = await ejecutor.ejecutar('consultar_ordenes_compra', { proveedor: prov }, ctx('compras'));
      expect(x.estado).toBe('parametro_invalido');
    }
  });

  it('detalle de orden sin empleado ni errores internos', async () => {
    const r = await ejecutor.ejecutar('consultar_ordenes_compra', { numero: 'OC-2' }, ctx('compras'));
    const reg = datos(r.contenido).registro as Record<string, unknown>;
    expect(reg.numero).toBe('OC-2');
    expect(reg.recepcion_en_proceso).toBe(true);
    expect(r.contenido).not.toContain('CANARIO_EMPLEADO');
    expect(r.contenido).not.toContain('CANARIO_ERROR_INTERNO');
  });

  it.each<ClaveUsuario>(['admin', 'gerencia', 'auditor'])('%s ve varias sedes', async (u) => {
    const ex = await ejecutor.ejecutar('consultar_existencias', {}, ctx(u));
    const pe = await ejecutor.ejecutar('consultar_pedidos', {}, ctx(u));
    const tr = await ejecutor.ejecutar('consultar_transferencias', {}, ctx(u));
    for (const s of [1, 2, 3, 4]) {
      expect(ex.contenido).toContain(marcaSede(s));
      expect(pe.contenido).toContain(marcaSede(s));
    }
    expect(datos(tr.contenido).filas).toHaveLength(4);
    const otra = await ejecutor.ejecutar('consultar_pedidos', { sede: 'Occidente' }, ctx(u));
    expect(otra.contenido).toContain(marcaSede(3));
    expect(otra.contenido).not.toContain(marcaSede(1));
  });

  it('productos: todos los roles', async () => {
    for (const u of ['vendedorSur', 'inventarioSur', 'compras', 'auditor'] as ClaveUsuario[]) {
      const r = await ejecutor.ejecutar('buscar_productos', { texto: 'SKU' }, ctx(u));
      expect(r.estado).toBe('ok');
      expect(datos(r.contenido).filas).toHaveLength(3);
    }
  });
});

describe('contrato: el ejecutor descarta filas fuera de alcance aunque el servicio las devuelva', () => {
  beforeEach(() => {
    servicios.ignorarFiltros = true;
  });

  it('existencias (INVENTARIO Sur)', async () => {
    const r = await ejecutor.ejecutar('consultar_existencias', {}, ctx('inventarioSur'));
    expect(r.descartadas).toBe(6);
    for (const s of [1, 3, 4]) expect(r.contenido).not.toContain(marcaSede(s));
    expect(r.contenido).toContain(marcaSede(2));
  });

  it('resumen (INVENTARIO Sur)', async () => {
    const r = await ejecutor.ejecutar('consultar_existencias', { modo: 'resumen' }, ctx('inventarioSur'));
    expect(datos(r.contenido).filas!.map((f) => f.sede)).toEqual(['Sede Sur']);
  });

  it('pedidos (VENDEDOR Norte)', async () => {
    const r = await ejecutor.ejecutar('consultar_pedidos', {}, ctx('vendedorNorte'));
    expect(r.descartadas).toBe(6);
    expect(datos(r.contenido).filas!.every((f) => String(f.numero).startsWith('PV-1-'))).toBe(true);
  });

  it('transferencias (INVENTARIO Sur): descarta las que no tienen origen ni destino en Sur', async () => {
    const r = await ejecutor.ejecutar('consultar_transferencias', {}, ctx('inventarioSur'));
    expect(
      datos(r.contenido)
        .filas!.map((f) => f.numero)
        .sort(),
    ).toEqual(['#11', '#13']);
    expect(r.descartadas).toBe(2);
  });
});

describe('errores del servicio: nunca confirman si algo existe', () => {
  it('401, 403 y 404 producen exactamente el mismo tool_result', async () => {
    const contenidos: string[] = [];
    for (const status of [401, 403, 404]) {
      servicios.forzar.set('/v1/pedidos', status);
      const r = await ejecutor.ejecutar('consultar_pedidos', { numero: 'PV-2-1' }, ctx('vendedorSur'));
      contenidos.push(r.contenido);
      expect(r.sesionExpirada ?? false).toBe(status === 401);
    }
    expect(new Set(contenidos).size).toBe(1);
    expect(contenidos[0]).toBe(SIN_ACCESO);
  });

  it('caída o timeout → "no disponible", sin detalles internos', async () => {
    servicios.forzar.set('/v1/ordenes', 500);
    const a = await ejecutor.ejecutar('consultar_ordenes_compra', {}, ctx('compras'));
    servicios.forzar.set('/v1/ordenes', 0);
    const b = await ejecutor.ejecutar('consultar_ordenes_compra', {}, ctx('compras'));
    expect(a.estado).toBe('no_disponible');
    expect(b.estado).toBe('no_disponible');
    expect(b.contenido).toMatch(/tardó demasiado/);
  });
});

describe('parámetros manipulados', () => {
  it.each<[string, unknown]>([
    ['consultar_pedidos', { sede: 'Sur', id_sede: 1 }],
    ['consultar_pedidos', { usuario: 'user_1' }],
    ['consultar_pedidos', { numero: "PV-2-1' OR 1=1" }],
    ['consultar_pedidos', { numero: '../internal/x' }],
    ['consultar_existencias', { rol: 'ADMINISTRADOR' }],
    ['consultar_existencias', { producto: 'x'.repeat(500) }],
    ['consultar_transferencias', { numero: 12 }],
    ['buscar_productos', { texto: ['a', 'b'] }],
    ['buscar_productos', 'texto plano'],
  ])('%s %j → parámetro inválido y sin llamadas', async (h, input) => {
    const r = await ejecutor.ejecutar(h, input, ctx('admin'));
    expect(r.estado).toBe('parametro_invalido');
    expect(servicios.llamadas).toHaveLength(0);
  });

  it('herramienta desconocida', async () => {
    const r = await ejecutor.ejecutar('ejecutar_sql', { sql: 'select 1' }, ctx('admin'));
    expect(r.estado).toBe('desconocida');
    expect(servicios.llamadas).toHaveLength(0);
  });

  it('sede inexistente → pide precisar, sin consultar el servicio dueño', async () => {
    const r = await ejecutor.ejecutar('consultar_pedidos', { sede: 'Marte' }, ctx('admin'));
    expect(r.estado).toBe('parametro_invalido');
    expect(llamadasA('ventas')).toHaveLength(0);
  });
});

describe('lista blanca y llamadas salientes', () => {
  it('ningún campo sensible llega al resultado de ninguna herramienta', async () => {
    const casos: [string, Record<string, unknown>][] = [
      ['buscar_productos', {}],
      ['consultar_existencias', {}],
      ['consultar_transferencias', { numero: '11' }],
      ['consultar_transferencias', { en_transito: true }],
      ['consultar_ordenes_compra', {}],
      ['consultar_ordenes_compra', { numero: '2' }],
      ['consultar_ordenes_compra', { modo: 'pendientes', proveedor: 'Andina' }],
      ['consultar_pedidos', {}],
      ['consultar_pedidos', { numero: 'PV-1-2' }],
    ];
    for (const [h, input] of casos) {
      const r = await ejecutor.ejecutar(h, input, ctx('admin'));
      expect(r.estado, `${h} ${JSON.stringify(input)}`).toBe('ok');
      for (const c of CANARIOS_SENSIBLES) expect(r.contenido).not.toContain(c);
      expect(r.contenido).not.toMatch(/id_cliente|id_empleado|id_usuario|clave_idempotencia|documento/);
    }
  });

  it('todas las llamadas llevan el JWT del usuario y solo rutas /v1 públicas', async () => {
    await ejecutor.ejecutar('consultar_pedidos', { almacen: 'Almacen Sur Principal' }, ctx('vendedorSur'));
    await ejecutor.ejecutar('consultar_ordenes_compra', { proveedor: 'Caribe' }, ctx('compras'));
    expect(servicios.llamadas.length).toBeGreaterThan(2);
    for (const l of servicios.llamadas) {
      expect(l.path.startsWith('/v1/')).toBe(true);
      expect(l.path).not.toMatch(/internal/i);
      expect(rutaPermitida(l.path)).toBe(true);
    }
    expect(
      servicios.llamadas
        .filter((l) => l.servicio === 'ventas')
        .every((l) => l.token === 'jwt-de-vendedorSur'),
    ).toBe(true);
    expect(
      servicios.llamadas.filter((l) => l.servicio === 'compras').every((l) => l.token === 'jwt-de-compras'),
    ).toBe(true);
  });

  it('el cliente HTTP envía Authorization del usuario y x-request-id, nunca x-service-token ni /internal', async () => {
    const vistas: { url: string; headers: Record<string, string> }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      vistas.push({ url, headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ data: [], total: 0 }), { status: 200 });
    }) as unknown as typeof fetch;
    const http = new ServiciosHttp(
      { catalogo: 'http://cat', inventarios: 'http://inv', compras: 'http://com', ventas: 'http://ven' },
      f,
    );
    const llamada = {
      token: 'abc.def.ghi',
      requestId: 'req-123456789',
      signal: new AbortController().signal,
      timeoutMs: 500,
    };
    await http.get('ventas', '/v1/pedidos?id_sede=2', llamada);
    expect(vistas[0]!.url).toBe('http://ven/v1/pedidos?id_sede=2');
    expect(vistas[0]!.headers.authorization).toBe('Bearer abc.def.ghi');
    expect(vistas[0]!.headers['x-request-id']).toBe('req-123456789');
    expect(Object.keys(vistas[0]!.headers).map((k) => k.toLowerCase())).not.toContain('x-service-token');
    for (const malo of ['/internal/clientes/1', '/v1/../internal/x', '/v1/internal/x', 'http://otro/v1/x'])
      await expect(http.get('catalogo', malo, llamada)).rejects.toThrow();
    expect(vistas).toHaveLength(1);
  });
});
