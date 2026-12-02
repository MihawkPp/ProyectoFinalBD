// Pruebas de integración contra una base real (rama `test` de Neon o réplica local de db/01).
// TEST_DATABASE_URL_CATALOGO: rol svc_catalogo (el del runtime). TEST_ADMIN_URL_CATALOGO: neondb_owner,
// solo para limpiar los registros PRUEBA-* que crean estas pruebas.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createPool, signAccessToken, type Rol } from '@empresa/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';

const DB = process.env.TEST_DATABASE_URL_CATALOGO;
const ADMIN = process.env.TEST_ADMIN_URL_CATALOGO;
const JWT = 'j'.repeat(48);
const SERVICE_TOKEN = 's'.repeat(32);

async function limpiar(c: pg.Client) {
  await c.query(`DELETE FROM producto_proveedor WHERE id_producto IN (SELECT id_producto FROM productos WHERE sku LIKE 'PRUEBA-%')
                 OR id_proveedor IN (SELECT id_proveedor FROM proveedores WHERE identificacion LIKE 'PRUEBA-%')`);
  await c.query(`DELETE FROM productos WHERE sku LIKE 'PRUEBA-%'`);
  await c.query(`DELETE FROM proveedores WHERE identificacion LIKE 'PRUEBA-%'`);
  await c.query(`DELETE FROM clientes WHERE num_documento LIKE 'PRUEBA-%'`);
  await c.query(`DELETE FROM categorias WHERE nombre LIKE 'PRUEBA %'`);
  await c.query(`DELETE FROM almacenes WHERE nombre LIKE 'PRUEBA %'`);
}

describe.skipIf(!DB || !ADMIN)('catalogo (integración)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin: pg.Client;
  const pool = DB ? createPool({ connectionString: DB }) : undefined;
  const tokens: Partial<Record<Rol, string>> = {};

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    await limpiar(admin);
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL_CATALOGO: DB!,
        JWT_SECRET: JWT,
        INTERNAL_SERVICE_TOKEN: SERVICE_TOKEN,
      }),
      { pool },
    );
    for (const [rol, id] of [
      ['ADMINISTRADOR', 1],
      ['VENDEDOR', 4],
      ['AUDITOR', 6],
    ] as const) {
      tokens[rol] = await signAccessToken(
        { sub: String(id), rol, id_empleado: id, id_sede: 1, nombre: rol, usuario: `user_${id}` },
        JWT,
      );
    }
  });

  afterAll(async () => {
    if (admin) await limpiar(admin);
    await app?.close();
    await pool?.end();
    await admin?.end();
  });

  const as = (rol: Rol) => ({ authorization: `Bearer ${tokens[rol]}` });
  const get = (url: string, rol: Rol = 'VENDEDOR') => app.inject({ method: 'GET', url, headers: as(rol) });
  const send = (method: 'POST' | 'PATCH', url: string, payload: unknown, rol: Rol = 'ADMINISTRADOR') =>
    app.inject({ method, url, payload: payload as object, headers: as(rol) });
  const internal = (method: 'GET' | 'POST', url: string, payload?: unknown, token = SERVICE_TOKEN) =>
    app.inject({ method, url, payload: payload as object, headers: { 'x-service-token': token } });

  it.each([
    ['/v1/sedes', 4],
    ['/v1/almacenes', 6],
    ['/v1/categorias', 5],
    ['/v1/productos', 80],
    ['/v1/productos?estado=ACTIVO', 76],
    ['/v1/productos?estado=INACTIVO', 4],
    ['/v1/proveedores', 10],
    ['/v1/clientes', 100],
  ])('GET %s → %i registros sembrados', async (url, total) => {
    const res = await get(url);
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBe(total);
  });

  it('paginación, orden por lista blanca y búsqueda literal', async () => {
    const p = (await get('/v1/productos?page=2&pageSize=10&sort=-precio_lista')).json();
    expect(p).toMatchObject({ page: 2, pageSize: 10, total: 80, totalPages: 8 });
    expect(p.data).toHaveLength(10);
    expect(p.data[0].precio_lista).toBe('176000.00'); // NUMERIC llega como string
    expect(Number(p.data[0].precio_lista)).toBeGreaterThanOrEqual(Number(p.data[9].precio_lista));

    expect((await get('/v1/productos?sort=password_hash')).statusCode).toBe(400);
    expect((await get('/v1/productos?sort=nombre;DROP')).statusCode).toBe(400);
    expect((await get('/v1/productos?q=%25')).json().total).toBe(0); // % se busca literal
    expect((await get('/v1/productos?q=SKU-0007')).json().total).toBe(1);
    expect(
      (await get('/v1/productos?id_categoria=1'))
        .json()
        .data.every((x: { id_categoria: number }) => x.id_categoria === 1),
    ).toBe(true);
  });

  it('producto con categoría y proveedores (producto_proveedor)', async () => {
    const res = (await get('/v1/productos/1')).json();
    expect(res).toMatchObject({ id_producto: 1, sku: 'SKU-0001', categoria: expect.any(String) });
    expect(res.proveedores_detalle.length).toBe(2); // ids ≤ 30 tienen 2 proveedores
    expect(res.proveedores_detalle[0].costo_referencia).toMatch(/^\d+\.\d{2}$/);
    expect((await get('/v1/productos/99999')).statusCode).toBe(404);
  });

  it('sede con sus almacenes; proveedor con productos que suministra', async () => {
    const cd = (await get('/v1/sedes/4')).json();
    expect(cd.almacenes_detalle.map((a: { tipo_almacen: string }) => a.tipo_almacen).sort()).toEqual([
      'DEVOLUCIONES',
      'MAYORISTA',
      'PRINCIPAL',
    ]);
    const v = (await get('/v1/proveedores/1')).json();
    expect(v.productos_detalle.length).toBe(v.productos);
  });

  it('sin token → 401; roles de solo lectura no escriben (403)', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/productos' })).statusCode).toBe(401);
    for (const rol of ['VENDEDOR', 'AUDITOR'] as const) {
      const res = await send('POST', '/v1/categorias', { nombre: 'PRUEBA X', descripcion: 'x x x' }, rol);
      expect(res.statusCode).toBe(403);
      expect(res.headers['content-type']).toContain('application/problem+json');
    }
  });

  it('ADMINISTRADOR crea, edita e inactiva un producto (sin borrado físico)', async () => {
    const cat = await send('POST', '/v1/categorias', {
      nombre: 'PRUEBA Categoría',
      descripcion: 'Creada por pruebas',
    });
    expect(cat.statusCode).toBe(201);
    const idCat = cat.json().id_categoria;

    const p = await send('POST', '/v1/productos', {
      sku: 'prueba-001',
      nombre: 'Producto de prueba',
      id_categoria: idCat,
      unidad_medida: 'UND',
      precio_lista: '12345.50',
    });
    expect(p.statusCode).toBe(201);
    expect(p.json()).toMatchObject({ sku: 'PRUEBA-001', precio_lista: '12345.50', estado: 'ACTIVO' });
    const id = p.json().id_producto;

    const u = await send('PATCH', `/v1/productos/${id}`, { estado: 'INACTIVO', precio_lista: '13000' });
    expect(u.json()).toMatchObject({ estado: 'INACTIVO', precio_lista: '13000.00' });

    expect(
      (await app.inject({ method: 'DELETE', url: `/v1/productos/${id}`, headers: as('ADMINISTRADOR') }))
        .statusCode,
    ).toBe(404);
    expect((await get(`/v1/productos/${id}`)).statusCode).toBe(200);
  });

  it('UNIQUE → 409 y FK → 422 con mensajes legibles', async () => {
    const dup = await send('POST', '/v1/productos', {
      sku: 'SKU-0001',
      nombre: 'Duplicado',
      id_categoria: 1,
      unidad_medida: 'UND',
      precio_lista: '1000',
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().detail).toBe('Ya existe un producto con ese SKU.');

    const fk = await send('POST', '/v1/productos', {
      sku: 'PRUEBA-FK',
      nombre: 'Sin categoría',
      id_categoria: 9999,
      unidad_medida: 'UND',
      precio_lista: '1000',
    });
    expect(fk.statusCode).toBe(422);
    expect(fk.json().detail).toBe('La categoría no existe.');

    const cli = await send('POST', '/v1/clientes', {
      tipo_documento: 'CC',
      num_documento: '1020000001', // sembrado como cliente 1 con tipo CC
      nombre_completo: 'Repetido',
      correo: 'x@y.co',
      telefono: '3001234567',
    });
    expect(cli.statusCode).toBe(409);
  });

  it('valida dinero y enums antes de llegar a la base (400)', async () => {
    for (const precio_lista of ['0', '-5', '12.345', 'abc', '1e5']) {
      const r = await send('POST', '/v1/productos', {
        sku: 'PRUEBA-BAD',
        nombre: 'Malo',
        id_categoria: 1,
        unidad_medida: 'UND',
        precio_lista,
      });
      expect(r.statusCode, precio_lista).toBe(400);
    }
    expect(
      (await send('POST', '/v1/almacenes', { id_sede: 1, nombre: 'PRUEBA A', tipo_almacen: 'OTRO' }))
        .statusCode,
    ).toBe(400);
    expect((await send('PATCH', '/v1/clientes/1', {})).statusCode).toBe(400);
  });

  it('relación producto-proveedor: crear, duplicar (409) y editar costo', async () => {
    const prov = await send('POST', '/v1/proveedores', {
      identificacion: 'PRUEBA-900',
      razon_social: 'Proveedor de prueba S.A.S.',
      ciudad: 'Cali',
      correo: 'ventas@prueba.co',
      telefono: '602 555 1234',
    });
    expect(prov.statusCode).toBe(201);
    const idProv = prov.json().id_proveedor;
    const body = { id_producto: 5, id_proveedor: idProv, costo_referencia: '9000', plazo_entrega_dias: 4 };
    expect((await send('POST', '/v1/producto-proveedor', body)).statusCode).toBe(201);
    expect((await send('POST', '/v1/producto-proveedor', body)).statusCode).toBe(409);
    const upd = await send('PATCH', `/v1/producto-proveedor/5/${idProv}`, { costo_referencia: '8800.5' });
    expect(upd.json()).toMatchObject({ costo_referencia: '8800.50', plazo_entrega_dias: 4 });
    const noExiste = await send('POST', '/v1/producto-proveedor', { ...body, id_producto: 99999 });
    expect(noExiste.statusCode).toBe(422);
    expect(noExiste.json().errors[0].campo).toBe('id_producto');
  });

  describe('rutas internas', () => {
    it('exigen x-service-token', async () => {
      expect(
        (await internal('GET', '/internal/sedes/1', undefined, 'otro-token-de-24-caracteres!!')).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'GET', url: '/internal/sedes/1', headers: as('ADMINISTRADOR') }))
          .statusCode,
      ).toBe(403);
    });

    it('GET /internal/sedes/:id (identidad valida empleados.id_sede)', async () => {
      expect((await internal('GET', '/internal/sedes/2')).json()).toMatchObject({
        id_sede: 2,
        nombre: 'Sede Sur',
      });
      expect((await internal('GET', '/internal/sedes/9')).statusCode).toBe(404);
    });

    it('almacenes: por id (id_sede y tipo) y por tipo DEVOLUCIONES', async () => {
      expect((await internal('GET', '/internal/almacenes/5')).json()).toMatchObject({
        id_almacen: 5,
        id_sede: 4,
        tipo_almacen: 'MAYORISTA',
      });
      const dev = (await internal('GET', '/internal/almacenes?tipo=DEVOLUCIONES')).json();
      expect(dev).toHaveLength(1);
      expect(dev[0]).toMatchObject({ id_sede: 4, tipo_almacen: 'DEVOLUCIONES' });
    });

    it('POST /internal/productos/lookup devuelve estado y precio (77–80 INACTIVO)', async () => {
      const r = (await internal('POST', '/internal/productos/lookup', { ids: [1, 77, 80, 99999] })).json();
      expect(r.map((p: { id_producto: number }) => p.id_producto)).toEqual([1, 77, 80]);
      expect(r[1]).toMatchObject({ estado: 'INACTIVO', precio_lista: '192100.00' });
    });

    it('GET /internal/productos devuelve la instantánea completa', async () => {
      const r = (await internal('GET', '/internal/productos')).json();
      expect(r.length).toBeGreaterThanOrEqual(80);
      expect(r[0]).toMatchObject({ id_producto: 1, sku: 'SKU-0001', categoria: expect.any(String) });
    });

    it('GET /internal/proveedores devuelve todos los proveedores', async () => {
      const r = (await internal('GET', '/internal/proveedores')).json();
      expect(r.length).toBeGreaterThanOrEqual(10);
      expect(r[0]).toMatchObject({ id_proveedor: 1, razon_social: expect.any(String) });
    });

    it('GET /internal/clientes devuelve todos los clientes', async () => {
      const r = (await internal('GET', '/internal/clientes')).json();
      expect(r.length).toBeGreaterThanOrEqual(100);
      expect(r[0]).toMatchObject({ id_cliente: expect.any(Number), nombre_completo: expect.any(String) });
    });

    it('clientes y costos de proveedor', async () => {
      expect((await internal('GET', '/internal/clientes/1')).json()).toMatchObject({ estado: 'ACTIVO' });
      const c = (
        await internal('POST', '/internal/producto-proveedor/costos', { id_proveedor: 1, ids: [1, 11, 2] })
      ).json();
      expect(c.map((x: { id_producto: number }) => x.id_producto)).toEqual([1, 11]);
    });
  });
});
