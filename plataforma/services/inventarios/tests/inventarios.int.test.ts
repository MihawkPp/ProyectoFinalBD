// Pruebas de integración contra una base real (rama `test` de Neon o réplica local de db/03 + db/09).
// TEST_DATABASE_URL_INVENTARIOS: rol svc_inventarios. TEST_ADMIN_URL_INVENTARIOS: neondb_owner, solo para
// guardar y restaurar el estado (las pruebas mueven stock y crean transferencias).
// Catálogo se simula con una instantánea fija igual a los datos sembrados de db/01.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createPool, signAccessToken, type Rol } from '@empresa/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { AlmacenCat, CatalogoPort, ProductoCat, Snapshot } from '../src/clients/catalogo.client';

const DB = process.env.TEST_DATABASE_URL_INVENTARIOS;
const ADMIN = process.env.TEST_ADMIN_URL_INVENTARIOS;
const JWT = 'j'.repeat(48);
const SERVICE_TOKEN = 's'.repeat(32);

const SEDES = ['', 'Sede Norte', 'Sede Sur', 'Sede Occidente', 'Centro de Distribucion'];
const ALMACENES: AlmacenCat[] = [
  [1, 1, 'Almacen Norte Principal', 'PRINCIPAL'],
  [2, 2, 'Almacen Sur Principal', 'PRINCIPAL'],
  [3, 3, 'Almacen Occidente Principal', 'PRINCIPAL'],
  [4, 4, 'CD Principal Bodega Central', 'PRINCIPAL'],
  [5, 4, 'CD Mayorista', 'MAYORISTA'],
  [6, 4, 'CD Devoluciones y Mermas', 'DEVOLUCIONES'],
].map(([id_almacen, id_sede, nombre, tipo_almacen]) => ({
  id_almacen: id_almacen as number,
  id_sede: id_sede as number,
  sede: SEDES[id_sede as number]!,
  nombre: nombre as string,
  tipo_almacen: tipo_almacen as string,
  estado: 'ACTIVO',
}));
const PRODUCTOS: ProductoCat[] = Array.from({ length: 80 }, (_, i) => {
  const g = i + 1;
  return {
    id_producto: g,
    sku: `SKU-${String(g).padStart(4, '0')}`,
    nombre: `Producto Corporativo ${g}`,
    id_categoria: (g % 5) + 1,
    categoria: `Categoría ${(g % 5) + 1}`,
    estado: g <= 76 ? 'ACTIVO' : 'INACTIVO',
  };
});

class CatalogoFalso implements CatalogoPort {
  caido = false;
  async snapshot(): Promise<Snapshot> {
    if (this.caido) throw Object.assign(new Error('caído'), { name: 'AppError', status: 503 });
    return {
      almacenes: new Map(ALMACENES.map((a) => [a.id_almacen, a])),
      productos: new Map(PRODUCTOS.map((p) => [p.id_producto, p])),
    };
  }
}

describe.skipIf(!DB || !ADMIN)('inventarios (integración)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin: pg.Client;
  const pool = DB ? createPool({ connectionString: DB }) : undefined;
  const catalogo = new CatalogoFalso();
  const tokens: Partial<Record<string, string>> = {};
  let maxTransf = 0;
  let maxMov = 0;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    // Respaldo del stock para dejar la base como estaba al terminar (sesión del cliente admin).
    await admin.query('CREATE TEMP TABLE respaldo_inv AS SELECT * FROM inventarios');
    maxTransf = Number(
      (await admin.query('SELECT coalesce(max(id_transferencia),0) AS m FROM transferencias')).rows[0].m,
    );
    maxMov = Number(
      (await admin.query('SELECT coalesce(max(id_movimiento),0) AS m FROM app_movimientos')).rows[0].m,
    );
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL_INVENTARIOS: DB!,
        JWT_SECRET: JWT,
        INTERNAL_SERVICE_TOKEN: SERVICE_TOKEN,
      }),
      { pool, catalogo },
    );
    const usuarios: [string, Rol, number, number][] = [
      ['admin', 'ADMINISTRADOR', 1, 1],
      ['gerencia', 'GERENCIA', 2, 1],
      ['invSur', 'INVENTARIO', 7, 2],
      ['invCD', 'INVENTARIO', 17, 4],
      ['vendedor', 'VENDEDOR', 4, 1],
      ['auditor', 'AUDITOR', 6, 2],
      ['compras', 'COMPRAS', 3, 1],
    ];
    for (const [k, rol, id, sede] of usuarios) {
      tokens[k] = await signAccessToken(
        { sub: String(id), rol, id_empleado: id, id_sede: sede, nombre: k, usuario: `user_${id}` },
        JWT,
      );
    }
  });

  afterAll(async () => {
    if (admin) {
      await admin.query('DELETE FROM app_movimientos WHERE id_movimiento > $1', [maxMov]);
      await admin.query(`DELETE FROM app_idempotencia WHERE clave LIKE 'prueba-%'`);
      await admin.query('DELETE FROM detalle_transferencia WHERE id_transferencia > $1', [maxTransf]);
      await admin.query('DELETE FROM transferencias WHERE id_transferencia > $1', [maxTransf]);
      // Restaura las transferencias sembradas que las pruebas cambiaron de estado.
      await admin.query(
        `UPDATE detalle_transferencia SET cantidad_recibida = NULL WHERE id_transferencia IN (10, 12, 25)`,
      );
      await admin.query(
        `UPDATE transferencias SET estado = 'SOLICITADA', fecha_despacho = NULL, fecha_recepcion = NULL WHERE id_transferencia = 12`,
      );
      await admin.query(
        `UPDATE transferencias SET estado = 'DESPACHADA', fecha_recepcion = NULL WHERE id_transferencia IN (10, 25)`,
      );
      await admin.query('DELETE FROM inventarios');
      await admin.query('INSERT INTO inventarios SELECT * FROM respaldo_inv');
    }
    await app?.close();
    await pool?.end();
    await admin?.end();
  });

  const h = (k: string) => ({ authorization: `Bearer ${tokens[k]}` });
  const get = (url: string, k = 'admin') => app.inject({ method: 'GET', url, headers: h(k) });
  const post = (url: string, payload: unknown, k = 'admin') =>
    app.inject({ method: 'POST', url, payload: payload as object, headers: h(k) });
  const mov = (payload: unknown, token = SERVICE_TOKEN) =>
    app.inject({
      method: 'POST',
      url: '/internal/movimientos',
      payload: payload as object,
      headers: { 'x-service-token': token },
    });
  const stock = async (almacen: number, producto: number) => {
    const r = await admin.query(
      'SELECT existencia_actual, stock_minimo FROM inventarios WHERE id_almacen = $1 AND id_producto = $2',
      [almacen, producto],
    );
    return r.rows[0] as { existencia_actual: number; stock_minimo: number } | undefined;
  };

  // ---------------------------------------------------------------- existencias
  describe('existencias', () => {
    it('472 filas sembradas; Sur sin productos > 72; filtros bajoMinimo y agotado', async () => {
      expect((await get('/v1/inventarios')).json().total).toBe(472);
      expect((await get('/v1/inventarios?id_sede=2')).json().total).toBe(72);
      expect((await get('/v1/inventarios?agotado=true')).json().total).toBe(41);
      expect((await get('/v1/inventarios?bajoMinimo=true')).json().total).toBe(104);
    });

    it('enriquece con catálogo y calcula el nivel', async () => {
      const r = (await get('/v1/inventarios?id_almacen=4&id_producto=20')).json().data[0];
      expect(r).toMatchObject({
        sku: 'SKU-0020',
        almacen: 'CD Principal Bodega Central',
        sede: 'Centro de Distribucion',
        nivel: 'OK',
      });
      const agotado = (await get('/v1/inventarios?agotado=true&pageSize=1')).json().data[0];
      expect(agotado.nivel).toBe('AGOTADO');
    });

    it('filtra por categoría y búsqueda usando la instantánea de catálogo', async () => {
      const c = (await get('/v1/inventarios?id_categoria=1&pageSize=200')).json();
      expect(c.data.every((r: { id_categoria: number }) => r.id_categoria === 1)).toBe(true);
      expect((await get('/v1/inventarios?q=SKU-0001&id_almacen=1')).json().total).toBe(1);
    });

    it('INVENTARIO de Sur solo ve su sede; pedir otra sede o almacén → 403', async () => {
      const r = (await get('/v1/inventarios?pageSize=200', 'invSur')).json();
      expect(r.total).toBe(72);
      expect(r.data.every((x: { id_sede: number }) => x.id_sede === 2)).toBe(true);
      expect((await get('/v1/inventarios?id_sede=1', 'invSur')).statusCode).toBe(403);
      expect((await get('/v1/inventarios?id_almacen=4', 'invSur')).statusCode).toBe(403);
    });

    it('VENDEDOR y COMPRAS no tienen acceso a inventarios; sin token → 401', async () => {
      expect((await get('/v1/inventarios', 'vendedor')).statusCode).toBe(403);
      expect((await get('/v1/inventarios', 'compras')).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: '/v1/inventarios' })).statusCode).toBe(401);
    });

    it('resumen por sede', async () => {
      const r = (await get('/v1/inventarios/resumen')).json();
      expect(r).toHaveLength(4);
      expect(r.reduce((s: number, x: { registros: number }) => s + x.registros, 0)).toBe(472);
      expect((await get('/v1/inventarios/resumen', 'invSur')).json()).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------- ajustes
  describe('ajustes', () => {
    it('fija la existencia contada y deja kardex AJUSTE con motivo y usuario', async () => {
      const antes = (await stock(2, 5))!.existencia_actual;
      const r = await post(
        '/v1/inventarios/ajustes',
        { id_almacen: 2, id_producto: 5, existencia_nueva: antes + 7, motivo: 'Conteo físico semanal' },
        'invSur',
      );
      expect(r.statusCode).toBe(201);
      expect(r.json()).toMatchObject({ existencia_actual: antes + 7, nivel: expect.any(String) });
      const k = (await get('/v1/inventarios/2/5/movimientos', 'invSur')).json();
      expect(k.data[0]).toMatchObject({
        tipo: 'AJUSTE',
        cantidad: 7,
        existencia_resultante: antes + 7,
        motivo: 'Conteo físico semanal',
        id_usuario: 7,
      });
    });

    it('sin diferencia → 422; motivo corto → 400; otra sede → 403; AUDITOR no escribe', async () => {
      const actual = (await stock(1, 1))!.existencia_actual;
      expect(
        (
          await post('/v1/inventarios/ajustes', {
            id_almacen: 1,
            id_producto: 1,
            existencia_nueva: actual,
            motivo: 'Sin cambios reales',
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await post('/v1/inventarios/ajustes', {
            id_almacen: 1,
            id_producto: 1,
            existencia_nueva: 1,
            motivo: 'x',
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await post(
            '/v1/inventarios/ajustes',
            { id_almacen: 1, id_producto: 1, existencia_nueva: 1, motivo: 'Conteo físico' },
            'invSur',
          )
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await post(
            '/v1/inventarios/ajustes',
            { id_almacen: 1, id_producto: 1, existencia_nueva: 1, motivo: 'Conteo físico' },
            'auditor',
          )
        ).statusCode,
      ).toBe(403);
    });

    it('crea la fila si no existía (Sur no tenía el producto 73) con stock_minimo 0', async () => {
      expect(await stock(2, 73)).toBeUndefined();
      expect(
        (
          await post('/v1/inventarios/ajustes', {
            id_almacen: 2,
            id_producto: 73,
            existencia_nueva: 4,
            motivo: 'Mercancía encontrada',
          })
        ).statusCode,
      ).toBe(201);
      expect(await stock(2, 73)).toEqual({ existencia_actual: 4, stock_minimo: 0 });
    });
  });

  // ---------------------------------------------------------------- movimientos internos
  describe('POST /internal/movimientos (idempotente)', () => {
    it('exige x-service-token', async () => {
      expect((await mov({}, 'otro-token-con-24-caracteres!')).statusCode).toBe(403);
    });

    it('misma clave dos veces → misma respuesta y el stock sube una sola vez', async () => {
      const antes = (await stock(1, 2))!.existencia_actual;
      const body = {
        tipo: 'ENTRADA',
        items: [{ id_almacen: 1, id_producto: 2, cantidad: 5 }],
        referencia: 'recepcion:900:1',
        idempotencyKey: 'prueba-entrada-1',
      };
      const a = await mov(body);
      const b = await mov(body);
      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect(b.headers['idempotent-replayed']).toBe('true');
      expect(b.json()).toEqual(a.json());
      expect((await stock(1, 2))!.existencia_actual).toBe(antes + 5);
      const k = await admin.query(
        `SELECT count(*)::int AS n FROM app_movimientos WHERE clave_idempotencia = 'prueba-entrada-1'`,
      );
      expect(k.rows[0].n).toBe(1);
    });

    it('llamadas concurrentes con la misma clave no duplican', async () => {
      const antes = (await stock(1, 3))!.existencia_actual;
      const body = {
        tipo: 'ENTRADA',
        items: [{ id_almacen: 1, id_producto: 3, cantidad: 2 }],
        referencia: 'recepcion:901:1',
        idempotencyKey: 'prueba-concurrente',
      };
      const rs = await Promise.all([mov(body), mov(body), mov(body)]);
      expect(rs.map((r) => r.statusCode)).toEqual([201, 201, 201]);
      expect((await stock(1, 3))!.existencia_actual).toBe(antes + 2);
    });

    it('misma clave con otro contenido → 422', async () => {
      const r = await mov({
        tipo: 'ENTRADA',
        items: [{ id_almacen: 1, id_producto: 2, cantidad: 6 }],
        referencia: 'recepcion:900:1',
        idempotencyKey: 'prueba-entrada-1',
      });
      expect(r.statusCode).toBe(422);
    });

    it('SALIDA con stock insuficiente → 409 con el producto afectado y nada cambia', async () => {
      const s1 = (await stock(1, 1))!.existencia_actual;
      const s2 = (await stock(1, 6))!.existencia_actual;
      const r = await mov({
        tipo: 'SALIDA',
        items: [
          { id_almacen: 1, id_producto: 1, cantidad: 1 },
          { id_almacen: 1, id_producto: 6, cantidad: s2 + 1 },
        ],
        referencia: 'pedido:1:999:despacho',
        idempotencyKey: 'prueba-salida-insuficiente',
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().detail).toContain('SKU-0006');
      expect(r.json().faltantes[0]).toMatchObject({ id_producto: 6, disponible: s2, solicitado: s2 + 1 });
      expect((await stock(1, 1))!.existencia_actual).toBe(s1);
      expect((await stock(1, 6))!.existencia_actual).toBe(s2);
      // La clave no queda registrada: un reintento posterior (con stock) puede funcionar.
      expect(
        (await admin.query(`SELECT 1 FROM app_idempotencia WHERE clave = 'prueba-salida-insuficiente'`))
          .rowCount,
      ).toBe(0);
    });

    it('SALIDA fusiona líneas repetidas del mismo producto', async () => {
      const antes = (await stock(4, 10))!.existencia_actual;
      const r = await mov({
        tipo: 'SALIDA',
        items: [
          { id_almacen: 4, id_producto: 10, cantidad: 1 },
          { id_almacen: 4, id_producto: 10, cantidad: 2 },
        ],
        referencia: 'pedido:4:998:despacho',
        idempotencyKey: 'prueba-salida-fusion',
      });
      expect(r.statusCode).toBe(201);
      expect(r.json().movimientos).toHaveLength(1);
      expect((await stock(4, 10))!.existencia_actual).toBe(antes - 3);
    });

    it('producto inexistente → 422; almacén inexistente → 422', async () => {
      expect(
        (
          await mov({
            tipo: 'ENTRADA',
            items: [{ id_almacen: 1, id_producto: 9999, cantidad: 1 }],
            referencia: 'x:1',
            idempotencyKey: 'prueba-noexiste-1',
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await mov({
            tipo: 'ENTRADA',
            items: [{ id_almacen: 99, id_producto: 1, cantidad: 1 }],
            referencia: 'x:1',
            idempotencyKey: 'prueba-noexiste-2',
          })
        ).statusCode,
      ).toBe(422);
    });

    it('POST /internal/existencias/consulta devuelve 0 para productos sin fila', async () => {
      const r = await app.inject({
        method: 'POST',
        url: '/internal/existencias/consulta',
        payload: { id_almacen: 2, ids: [1, 80] },
        headers: { 'x-service-token': SERVICE_TOKEN },
      });
      expect(r.json()).toMatchObject({
        id_sede: 2,
        existencias: [{ id_producto: 1 }, { id_producto: 80, existencia_actual: 0 }],
      });
    });
  });

  // ---------------------------------------------------------------- transferencias
  describe('transferencias', () => {
    it('25 sembradas; INVENTARIO de Sur ve solo las que tocan su sede (9)', async () => {
      expect((await get('/v1/transferencias')).json().total).toBe(25);
      const sur = (await get('/v1/transferencias?pageSize=50', 'invSur')).json();
      expect(sur.total).toBe(9);
      expect((await get('/v1/transferencias/6', 'invSur')).statusCode).toBe(403); // CD → Norte
    });

    it('detalle con nombres y diferencias de recepción (sembradas: 18 de 20)', async () => {
      const t = (await get('/v1/transferencias/4')).json(); // RECIBIDA, id múltiplo de 4
      expect(t).toMatchObject({
        estado: 'RECIBIDA',
        almacen_origen: 'CD Principal Bodega Central',
        con_diferencias: true,
      });
      expect(t.lineas[0]).toMatchObject({ cantidad_enviada: 20, cantidad_recibida: 18, diferencia: -2 });
    });

    it('ciclo completo: solicitar → despachar (baja origen) → recibir con diferencia (sube destino)', async () => {
      const o = (await stock(2, 5))!.existencia_actual;
      const d = (await stock(1, 5))!.existencia_actual;
      const c = await post(
        '/v1/transferencias',
        {
          id_almacen_origen: 2,
          id_almacen_destino: 1,
          items: [
            { id_producto: 5, cantidad: 2 },
            { id_producto: 5, cantidad: 1 },
          ],
        },
        'invSur',
      );
      expect(c.statusCode).toBe(201);
      const t = c.json();
      expect(t).toMatchObject({ estado: 'SOLICITADA', lineas: [{ id_producto: 5, cantidad_enviada: 3 }] });

      const desp = await post(`/v1/transferencias/${t.id_transferencia}/despachar`, {}, 'invSur');
      expect(desp.statusCode).toBe(200);
      expect(desp.json()).toMatchObject({ estado: 'DESPACHADA', fecha_despacho: expect.any(String) });
      expect((await stock(2, 5))!.existencia_actual).toBe(o - 3);

      // Sur no puede recibir en Norte (el destino no es de su sede)
      expect(
        (
          await post(
            `/v1/transferencias/${t.id_transferencia}/recibir`,
            { items: [{ id_producto: 5, cantidad_recibida: 2 }] },
            'invSur',
          )
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await post(`/v1/transferencias/${t.id_transferencia}/recibir`, {
            items: [{ id_producto: 5, cantidad_recibida: 4 }],
          })
        ).statusCode,
      ).toBe(422);
      const rec = await post(`/v1/transferencias/${t.id_transferencia}/recibir`, {
        items: [{ id_producto: 5, cantidad_recibida: 2 }],
      });
      expect(rec.statusCode).toBe(200);
      expect(rec.json()).toMatchObject({
        estado: 'RECIBIDA',
        con_diferencias: true,
        lineas: [{ diferencia: -1 }],
      });
      expect((await stock(1, 5))!.existencia_actual).toBe(d + 2);

      const kd = await admin.query(
        `SELECT tipo, cantidad FROM app_movimientos WHERE referencia LIKE $1 ORDER BY id_movimiento`,
        [`transferencia:${t.id_transferencia}:%`],
      );
      expect(kd.rows).toEqual([
        { tipo: 'SALIDA', cantidad: -3 },
        { tipo: 'ENTRADA', cantidad: 2 },
      ]);
    });

    it('transiciones inválidas → 409; cancelar solo desde SOLICITADA', async () => {
      expect((await post('/v1/transferencias/1/despachar', {})).statusCode).toBe(409); // RECIBIDA
      const c = await post('/v1/transferencias/10/cancelar', {}); // DESPACHADA
      expect(c.statusCode).toBe(409);
      expect(c.json().detail).toContain('debe recibirse');
      expect((await post('/v1/transferencias/12/cancelar', {})).json().estado).toBe('CANCELADA');
      expect((await post('/v1/transferencias/12/cancelar', {})).statusCode).toBe(409);
    });

    it('despachar sin stock suficiente → 409 y la transferencia sigue SOLICITADA', async () => {
      const disp = (await stock(4, 30))!.existencia_actual;
      const t = (
        await post('/v1/transferencias', {
          id_almacen_origen: 4,
          id_almacen_destino: 3,
          items: [{ id_producto: 30, cantidad: disp + 50 }],
        })
      ).json();
      const r = await post(`/v1/transferencias/${t.id_transferencia}/despachar`, {});
      expect(r.statusCode).toBe(409);
      expect((await get(`/v1/transferencias/${t.id_transferencia}`)).json().estado).toBe('SOLICITADA');
      expect((await stock(4, 30))!.existencia_actual).toBe(disp);
    });

    it('INVENTARIO de Sur no despacha desde un almacén de otra sede', async () => {
      // Transferencia CD → Sur: Sur la ve, pero el origen no es suyo.
      const t = (
        await post(
          '/v1/transferencias',
          { id_almacen_origen: 4, id_almacen_destino: 2, items: [{ id_producto: 1, cantidad: 1 }] },
          'invSur',
        )
      ).json();
      expect(
        (await post(`/v1/transferencias/${t.id_transferencia}/despachar`, {}, 'invSur')).statusCode,
      ).toBe(403);
      expect((await post(`/v1/transferencias/${t.id_transferencia}/despachar`, {}, 'invCD')).statusCode).toBe(
        200,
      );
      expect(
        (
          await post(
            '/v1/transferencias',
            { id_almacen_origen: 4, id_almacen_destino: 1, items: [{ id_producto: 1, cantidad: 1 }] },
            'invSur',
          )
        ).statusCode,
      ).toBe(403);
    });

    it('origen = destino → 400; almacén inexistente → 422', async () => {
      expect(
        (
          await post('/v1/transferencias', {
            id_almacen_origen: 1,
            id_almacen_destino: 1,
            items: [{ id_producto: 1, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await post('/v1/transferencias', {
            id_almacen_origen: 1,
            id_almacen_destino: 77,
            items: [{ id_producto: 1, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(422);
    });

    it('en tránsito: días contra hoy y contra la fecha de corte 2026-10-31', async () => {
      const r = (await get('/v1/transferencias/en-transito')).json();
      expect(r.fecha_corte).toBe('2026-10-31');
      const sembradas = r.data.filter((x: { id_transferencia: number }) => x.id_transferencia <= 25);
      expect(sembradas.length).toBeGreaterThanOrEqual(6);
      const t25 = sembradas.find((x: { id_transferencia: number }) => x.id_transferencia === 25);
      expect(t25).toMatchObject({ fecha_despacho: '2026-10-22', dias_corte: 9, sku: expect.any(String) });
      expect(t25.dias_hoy).toBeGreaterThanOrEqual(t25.dias_corte);
    });

    it('si catálogo está caído y no hay instantánea, responde 503 legible', async () => {
      const otra = await buildApp(
        loadConfig({
          NODE_ENV: 'test',
          DATABASE_URL_INVENTARIOS: DB!,
          JWT_SECRET: JWT,
          INTERNAL_SERVICE_TOKEN: SERVICE_TOKEN,
          CATALOGO_URL: 'http://127.0.0.1:9',
        }),
        { pool },
      );
      const r = await otra.inject({ method: 'GET', url: '/v1/inventarios', headers: h('admin') });
      expect(r.statusCode).toBe(503);
      expect(r.json().detail).toContain('catálogo');
      await otra.close();
    });
  });
});
