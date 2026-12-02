// Pruebas de integración contra una base real (rama `test` de Neon o réplica local de db/05 + db/09).
// TEST_DATABASE_URL_VENTAS: rol svc_ventas. TEST_ADMIN_URL_VENTAS: neondb_owner, solo para limpiar lo que
// crean las pruebas. Catálogo, inventarios e identidad se simulan: así se prueban caídas, stock insuficiente
// y fallas parciales de las sagas.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import Decimal from 'decimal.js';
import {
  AppError,
  conflict,
  createPool,
  serviceUnavailable,
  sha256Hex,
  signAccessToken,
  type Rol,
} from '@empresa/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { CatalogoPort, Snapshot } from '../src/clients/catalogo.client';
import type { ExistenciasAlmacen, InventariosPort, MovimientoBody } from '../src/clients/inventarios.client';
import type { IdentidadPort } from '../src/clients/identidad.client';
import type { SagaService } from '../src/services/saga.service';
import { fusionarItems } from '../src/services/pedidos.service';
import { fusionarDevolucion } from '../src/services/devoluciones.service';

const DB = process.env.TEST_DATABASE_URL_VENTAS;
const ADMIN = process.env.TEST_ADMIN_URL_VENTAS;
const JWT = 'j'.repeat(48);
const SERVICE_TOKEN = 's'.repeat(32);

const SEDES = ['', 'Sede Norte', 'Sede Sur', 'Sede Occidente', 'Centro de Distribucion'];
const precio = (id: number) => (15000 + id * 2300).toFixed(2);

class CatalogoFalso implements CatalogoPort {
  caido = false;
  async snapshot(): Promise<Snapshot> {
    if (this.caido) throw serviceUnavailable('El servicio de catálogo no respondió.');
    return {
      almacenes: new Map(
        [
          [1, 1, 'Almacen Norte Principal', 'PRINCIPAL'],
          [2, 2, 'Almacen Sur Principal', 'PRINCIPAL'],
          [3, 3, 'Almacen Occidente Principal', 'PRINCIPAL'],
          [4, 4, 'CD Principal Bodega Central', 'PRINCIPAL'],
          [5, 4, 'CD Mayorista', 'MAYORISTA'],
          [6, 4, 'CD Devoluciones y Mermas', 'DEVOLUCIONES'],
        ].map(([id, sede, nombre, tipo]) => [
          id as number,
          {
            id_almacen: id as number,
            id_sede: sede as number,
            sede: SEDES[sede as number]!,
            nombre: nombre as string,
            tipo_almacen: tipo as string,
            estado: 'ACTIVO',
          },
        ]),
      ),
      productos: new Map(
        Array.from({ length: 80 }, (_, i) => i + 1).map((g) => [
          g,
          {
            id_producto: g,
            sku: `SKU-${String(g).padStart(4, '0')}`,
            nombre: `Producto Corporativo ${g}`,
            id_categoria: (g % 5) + 1,
            categoria: `Categoría ${(g % 5) + 1}`,
            precio_lista: precio(g),
            estado: g <= 76 ? 'ACTIVO' : 'INACTIVO',
          },
        ]),
      ),
      clientes: new Map(
        Array.from({ length: 100 }, (_, i) => i + 1).map((c) => [
          c,
          {
            id_cliente: c,
            tipo_documento: 'CC',
            num_documento: String(1000 + c),
            nombre_completo: `Cliente ${c}`,
            estado: c === 100 ? 'INACTIVO' : 'ACTIVO',
          },
        ]),
      ),
    };
  }
  invalidate() {}
}

/** Doble de inventarios con la semántica del servicio real: idempotencia por clave y stock sin negativos. */
class InventariosFalso implements InventariosPort {
  modo: 'ok' | 'caido' = 'ok';
  llamadas: MovimientoBody[] = [];
  aplicadas = new Map<string, string>();
  stock = new Map<string, number>();
  k = (a: number, p: number) => `${a}:${p}`;
  async movimiento(b: MovimientoBody) {
    this.llamadas.push(b);
    if (this.modo === 'caido') throw serviceUnavailable('El servicio inventarios no respondió.');
    const hash = sha256Hex(JSON.stringify(b.items));
    const previa = this.aplicadas.get(b.idempotencyKey);
    if (previa) {
      if (previa !== hash) throw new AppError(422, 'Clave reutilizada', 'otra solicitud');
      return { repetida: true };
    }
    if (b.tipo === 'SALIDA')
      for (const i of b.items) {
        const d = this.stock.get(this.k(i.id_almacen, i.id_producto)) ?? 0;
        if (d < i.cantidad)
          throw conflict(
            `Stock insuficiente para SKU-${i.id_producto}: disponible ${d}, solicitado ${i.cantidad}.`,
          );
      }
    this.aplicadas.set(b.idempotencyKey, hash);
    for (const i of b.items) {
      const key = this.k(i.id_almacen, i.id_producto);
      this.stock.set(key, (this.stock.get(key) ?? 0) + (b.tipo === 'SALIDA' ? -i.cantidad : i.cantidad));
    }
    return { ok: true };
  }
  async existencias(idAlmacen: number, ids: number[]): Promise<ExistenciasAlmacen> {
    if (this.modo === 'caido') throw serviceUnavailable('El servicio inventarios no respondió.');
    return {
      id_almacen: idAlmacen,
      id_sede: 1,
      existencias: ids.map((id) => ({
        id_producto: id,
        existencia_actual: this.stock.get(this.k(idAlmacen, id)) ?? 0,
        stock_minimo: 0,
      })),
    };
  }
}

class IdentidadFalsa implements IdentidadPort {
  async empleados(ids: number[]) {
    return new Map(
      ids.map((id) => [
        id,
        { id_empleado: id, id_sede: 1, nombre_completo: `Empleado ${id}`, cargo: 'Ventas', estado: 'ACTIVO' },
      ]),
    );
  }
}

describe('reglas puras', () => {
  it('fusiona líneas repetidas del pedido', () => {
    expect(
      fusionarItems([
        { id_producto: 3, cantidad: 1 },
        { id_producto: 1, cantidad: 2 },
        { id_producto: 3, cantidad: 4 },
      ]),
    ).toEqual([
      { id_producto: 1, cantidad: 2 },
      { id_producto: 3, cantidad: 5 },
    ]);
  });
  it('devolución: mismo producto solo con la misma condición', () => {
    expect(
      fusionarDevolucion([
        { id_producto: 1, cantidad: 1, condicion_producto: 'NUEVO' },
        { id_producto: 1, cantidad: 2, condicion_producto: 'NUEVO' },
      ]),
    ).toEqual([{ id_producto: 1, cantidad: 3, condicion_producto: 'NUEVO' }]);
    expect(() =>
      fusionarDevolucion([
        { id_producto: 1, cantidad: 1, condicion_producto: 'NUEVO' },
        { id_producto: 1, cantidad: 1, condicion_producto: 'AVERIADO' },
      ]),
    ).toThrow(/condiciones distintas/);
  });
});

describe.skipIf(!DB || !ADMIN)('ventas (integración)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin: pg.Client;
  const pool = DB ? createPool({ connectionString: DB }) : undefined;
  const catalogo = new CatalogoFalso();
  const inventarios = new InventariosFalso();
  const fallas = { fallarAntesDeConfirmar: 0 };
  const tokens: Partial<Record<string, string>> = {};
  let maxPedido = 0;
  let maxPago = 0;
  let maxDev = 0;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    const m = async (sql: string) => Number((await admin.query(sql)).rows[0].m);
    maxPedido = await m('SELECT coalesce(max(id_pedido),0) AS m FROM pedidos_venta');
    maxPago = await m('SELECT coalesce(max(id_pago),0) AS m FROM pagos');
    maxDev = await m('SELECT coalesce(max(id_devolucion),0) AS m FROM devoluciones');
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL_VENTAS: DB!,
        JWT_SECRET: JWT,
        INTERNAL_SERVICE_TOKEN: SERVICE_TOKEN,
        OUTBOX_INTERVAL_SECONDS: '0',
      }),
      {
        pool,
        catalogo,
        inventarios,
        identidad: new IdentidadFalsa(),
        fallas: {
          antesDeConfirmar: () => {
            if (fallas.fallarAntesDeConfirmar > 0) {
              fallas.fallarAntesDeConfirmar--;
              throw new Error('caída simulada antes del COMMIT local');
            }
          },
        },
      },
    );
    const usuarios: [string, Rol, number, number][] = [
      ['admin', 'ADMINISTRADOR', 1, 1],
      ['gerencia', 'GERENCIA', 2, 1],
      ['compras', 'COMPRAS', 3, 1],
      ['vendedor', 'VENDEDOR', 4, 1],
      ['vendedorSur', 'VENDEDOR', 9, 2],
      ['auditor', 'AUDITOR', 6, 2],
      ['inventario', 'INVENTARIO', 7, 2],
    ];
    for (const [k, rol, id, sede] of usuarios)
      tokens[k] = await signAccessToken(
        { sub: String(id), rol, id_empleado: id, id_sede: sede, nombre: k, usuario: `user_${id}` },
        JWT,
      );
    // stock inicial en el doble de inventarios
    for (const [alm, prod, n] of [
      [1, 1, 50],
      [1, 2, 50],
      [1, 3, 2],
      [2, 1, 10],
    ] as const)
      inventarios.stock.set(inventarios.k(alm, prod), n);
  });

  afterAll(async () => {
    if (admin) {
      await admin.query('DELETE FROM detalle_devolucion WHERE id_devolucion > $1', [maxDev]);
      await admin.query('DELETE FROM devoluciones WHERE id_devolucion > $1', [maxDev]);
      await admin.query('DELETE FROM pagos WHERE id_pago > $1', [maxPago]);
      await admin.query('DELETE FROM detalle_pedido WHERE id_pedido > $1', [maxPedido]);
      await admin.query('DELETE FROM pedidos_venta WHERE id_pedido > $1', [maxPedido]);
      await admin.query('DELETE FROM app_outbox');
      await admin.query('DELETE FROM app_idempotencia');
    }
    await app?.close();
    await pool?.end();
    await admin?.end();
  });

  const h = (k: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${tokens[k]}`,
    ...extra,
  });
  const get = (url: string, k = 'vendedor') => app.inject({ method: 'GET', url, headers: h(k) });
  const post = (url: string, payload: unknown = {}, k = 'vendedor', extra: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload: payload as object, headers: h(k, extra) });
  const saga = () => (app as unknown as { saga: SagaService }).saga;

  /** Pedido nuevo de Norte (almacén 1): 2 und del producto 1 y 1 und del producto 2. */
  const nuevoPedido = async (
    items = [
      { id_producto: 1, cantidad: 2 },
      { id_producto: 2, cantidad: 1 },
    ],
  ) => {
    const r = await post('/v1/pedidos', { id_almacen: 1, id_cliente: 5, items });
    expect(r.statusCode, r.body).toBe(201);
    return r.json() as { id_sede: number; id_pedido: number; total: string };
  };
  const url = (p: { id_sede: number; id_pedido: number }, s = '') =>
    `/v1/pedidos/${p.id_sede}/${p.id_pedido}${s}`;
  const estadoDe = async (p: { id_sede: number; id_pedido: number }) =>
    (await get(url(p), 'admin')).json().estado as string;

  describe('crear pedido', () => {
    it('VENDEDOR: sede y vendedor salen del token; precio de lista copiado; total en el servidor', async () => {
      const r = await post('/v1/pedidos', {
        id_almacen: 1,
        id_cliente: 5,
        items: [
          { id_producto: 1, cantidad: 1 },
          { id_producto: 2, cantidad: 1 },
          { id_producto: 1, cantidad: 1 },
        ],
      });
      expect(r.statusCode, r.body).toBe(201);
      const p = r.json();
      expect(p).toMatchObject({ id_sede: 1, id_empleado: 4, estado: 'PENDIENTE', cliente: 'Cliente 5' });
      expect(p.lineas).toHaveLength(2);
      expect(p.lineas[0]).toMatchObject({ id_producto: 1, cantidad: 2, precio_unitario: precio(1) });
      expect(p.total).toBe(new Decimal(precio(1)).times(2).plus(precio(2)).toFixed(2));
      expect(p.saldo).toBe(p.total);
      expect(JSON.stringify(p)).not.toContain('password_hash');
    });

    it('almacén de otra sede → 422; pedir otra sede → 403; almacén de devoluciones → 422', async () => {
      expect(
        (
          await post('/v1/pedidos', {
            id_almacen: 2,
            id_cliente: 5,
            items: [{ id_producto: 1, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await post('/v1/pedidos', {
            id_sede: 2,
            id_almacen: 2,
            id_cliente: 5,
            items: [{ id_producto: 1, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(403);
      const r = await post(
        '/v1/pedidos',
        { id_almacen: 6, id_cliente: 5, items: [{ id_producto: 1, cantidad: 1 }] },
        'admin',
      );
      expect(r.statusCode).toBe(422);
      expect(r.json().errors[0].mensaje).toMatch(/devoluciones/);
    });

    it('ADMINISTRADOR puede vender en otra sede (la del almacén)', async () => {
      const r = await post(
        '/v1/pedidos',
        { id_almacen: 2, id_cliente: 7, items: [{ id_producto: 1, cantidad: 1 }] },
        'admin',
      );
      expect(r.statusCode, r.body).toBe(201);
      expect(r.json()).toMatchObject({ id_sede: 2, id_empleado: 1 });
    });

    it('producto INACTIVO (77–80) o cliente INACTIVO → 422', async () => {
      const r = await post('/v1/pedidos', {
        id_almacen: 1,
        id_cliente: 5,
        items: [{ id_producto: 77, cantidad: 1 }],
      });
      expect(r.statusCode).toBe(422);
      expect(r.json().errors[0].mensaje).toMatch(/INACTIVO/);
      expect(
        (
          await post('/v1/pedidos', {
            id_almacen: 1,
            id_cliente: 100,
            items: [{ id_producto: 1, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(422);
    });

    it('stock insuficiente al crear → 409 con los faltantes y nada se inserta', async () => {
      const antes = Number((await admin.query('SELECT count(*) AS n FROM pedidos_venta')).rows[0].n);
      const r = await post('/v1/pedidos', {
        id_almacen: 1,
        id_cliente: 5,
        items: [{ id_producto: 3, cantidad: 5 }],
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().faltantes[0]).toMatchObject({ id_producto: 3, disponible: 2, solicitado: 5 });
      expect(Number((await admin.query('SELECT count(*) AS n FROM pedidos_venta')).rows[0].n)).toBe(antes);
    });

    it('inventarios caído al crear → 503 (no se puede verificar el stock)', async () => {
      inventarios.modo = 'caido';
      try {
        expect(
          (
            await post('/v1/pedidos', {
              id_almacen: 1,
              id_cliente: 5,
              items: [{ id_producto: 1, cantidad: 1 }],
            })
          ).statusCode,
        ).toBe(503);
      } finally {
        inventarios.modo = 'ok';
      }
    });

    it('Idempotency-Key: el doble envío devuelve el mismo pedido', async () => {
      const body = { id_almacen: 1, id_cliente: 9, items: [{ id_producto: 2, cantidad: 1 }] };
      const r1 = await post('/v1/pedidos', body, 'vendedor', { 'idempotency-key': 'pedido-dup-0001' });
      const r2 = await post('/v1/pedidos', body, 'vendedor', { 'idempotency-key': 'pedido-dup-0001' });
      expect(r1.statusCode).toBe(201);
      expect(r2.statusCode).toBe(201);
      expect(r2.headers['idempotent-replayed']).toBe('true');
      expect(r2.json().id_pedido).toBe(r1.json().id_pedido);
    });

    it('disponibilidad: existencias y precio para el asistente', async () => {
      const r = await get('/v1/pedidos/disponibilidad?id_almacen=1&ids=1,3');
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().productos).toEqual([
        expect.objectContaining({ id_producto: 1, precio_lista: precio(1) }),
        expect.objectContaining({ id_producto: 3, existencia_actual: 2 }),
      ]);
      expect((await get('/v1/pedidos/disponibilidad?id_almacen=2&ids=1')).statusCode).toBe(403);
    });
  });

  describe('aislamiento y permisos', () => {
    it('VENDEDOR de Norte no lee ni opera pedidos de Sur', async () => {
      const sur = (
        await post(
          '/v1/pedidos',
          { id_almacen: 2, id_cliente: 3, items: [{ id_producto: 1, cantidad: 1 }] },
          'vendedorSur',
        )
      ).json();
      expect(sur.id_sede).toBe(2);
      expect((await get(url(sur))).statusCode).toBe(403);
      expect((await post(url(sur, '/confirmar'))).statusCode).toBe(403);
      expect((await post(url(sur, '/pagos'), { valor: '1000', medio_pago: 'EFECTIVO' })).statusCode).toBe(
        403,
      );
      expect((await get('/v1/pedidos?id_sede=2')).statusCode).toBe(403);
      const lista = (await get('/v1/pedidos?pageSize=200')).json();
      expect(lista.data.every((p: { id_sede: number }) => p.id_sede === 1)).toBe(true);
    });

    it('AUDITOR y GERENCIA leen pero no escriben; COMPRAS e INVENTARIO no ven ventas', async () => {
      expect((await get('/v1/pedidos?id_sede=2', 'auditor')).statusCode).toBe(200);
      expect((await get('/v1/pedidos', 'gerencia')).statusCode).toBe(200);
      const body = { id_almacen: 1, id_cliente: 5, items: [{ id_producto: 1, cantidad: 1 }] };
      expect((await post('/v1/pedidos', body, 'auditor')).statusCode).toBe(403);
      expect((await post('/v1/pedidos', body, 'gerencia')).statusCode).toBe(403);
      expect((await get('/v1/pedidos', 'compras')).statusCode).toBe(403);
      expect((await get('/v1/devoluciones', 'inventario')).statusCode).toBe(403);
    });

    it('listado: filtros, búsqueda por cliente y saldo calculado en el servidor', async () => {
      const r = (await get('/v1/pedidos?estado=DESPACHADO&con_saldo=true&pageSize=5', 'admin')).json();
      expect(r.total).toBeGreaterThan(0);
      for (const p of r.data) {
        expect(p.estado).toBe('DESPACHADO');
        expect(new Decimal(p.saldo).gt(0)).toBe(true);
        expect(new Decimal(p.total).minus(p.pagado).toFixed(2)).toBe(new Decimal(p.saldo).toFixed(2));
      }
      const q = (await get('/v1/pedidos?q=Cliente%209&pageSize=50', 'admin')).json();
      expect(q.data.length).toBeGreaterThan(0);
      expect(q.data.every((p: { cliente: string }) => p.cliente.startsWith('Cliente 9'))).toBe(true);
      expect((await get('/v1/pedidos?sort=password_hash', 'admin')).statusCode).toBe(400);
    });
  });

  describe('pedido → pago → despacho → entrega', () => {
    it('flujo completo: el stock baja una sola vez con la clave determinista', async () => {
      const p = await nuevoPedido();
      expect((await post(url(p, '/entregar'))).statusCode).toBe(409); // PENDIENTE no se entrega
      expect((await post(url(p, '/despachar'))).statusCode).toBe(409); // sin confirmar
      expect((await post(url(p, '/confirmar'))).json().estado).toBe('CONFIRMADO');

      const total = new Decimal(p.total);
      const mitad = total.div(2).toDecimalPlaces(2);
      const pago1 = await post(
        url(p, '/pagos'),
        { valor: mitad.toFixed(2), medio_pago: 'TARJETA' },
        'vendedor',
        {
          'idempotency-key': 'pago-clave-0001',
        },
      );
      expect(pago1.statusCode, pago1.body).toBe(201);
      expect(pago1.json()).toMatchObject({ estado: 'PENDIENTE', medio_pago: 'TARJETA' });
      // el resto + 1 peso supera el total contando el pendiente (C3)
      const sobre = await post(url(p, '/pagos'), {
        valor: total.minus(mitad).plus(1).toFixed(2),
        medio_pago: 'PSE',
      });
      expect(sobre.statusCode).toBe(409);
      expect(sobre.json().maximo).toBe(total.minus(mitad).toFixed(2));
      const conf = await post(`/v1/pagos/${p.id_sede}/${pago1.json().id_pago}/confirmar`);
      expect(conf.statusCode, conf.body).toBe(200);
      expect((await post(`/v1/pagos/${p.id_sede}/${pago1.json().id_pago}/confirmar`)).statusCode).toBe(409);
      expect((await post(url(p, '/anular'))).statusCode).toBe(409); // tiene pagos CONFIRMADO (B2)

      const antes = inventarios.stock.get('1:1')!;
      const d = await post(url(p, '/despachar'));
      expect(d.statusCode, d.body).toBe(200);
      expect(d.json()).toMatchObject({ estado: 'DESPACHADO', despacho_pendiente: null });
      expect(inventarios.stock.get('1:1')).toBe(antes - 2);
      const mov = inventarios.llamadas.at(-1)!;
      expect(mov).toMatchObject({
        tipo: 'SALIDA',
        idempotencyKey: `pedido:${p.id_sede}:${p.id_pedido}:despacho`,
        referencia: `pedido:${p.id_sede}:${p.id_pedido}:despacho`,
      });
      expect((await post(url(p, '/despachar'))).statusCode).toBe(409); // ya despachado

      const e = await post(url(p, '/entregar'));
      expect(e.json()).toMatchObject({ estado: 'ENTREGADO', pagado: mitad.toFixed(2) });
      expect(e.json().saldo).toBe(total.minus(mitad).toFixed(2));
    });

    it('anular: desde PENDIENTE o CONFIRMADO sin pagos confirmados; no desde DESPACHADO', async () => {
      const p = await nuevoPedido();
      const pago = (await post(url(p, '/pagos'), { valor: '1000', medio_pago: 'EFECTIVO' })).json();
      expect((await post(url(p, '/anular'))).json().estado).toBe('ANULADO');
      expect((await post(`/v1/pagos/${p.id_sede}/${pago.id_pago}/confirmar`)).statusCode).toBe(409);
      expect((await post(`/v1/pagos/${p.id_sede}/${pago.id_pago}/rechazar`)).json().estado).toBe('RECHAZADO');
      expect((await post(url(p, '/pagos'), { valor: '1000', medio_pago: 'EFECTIVO' })).statusCode).toBe(409);
      expect((await post(url(p, '/confirmar'))).statusCode).toBe(409);
    });
  });

  describe('saga de despacho', () => {
    it('inventarios caído → 503, el pedido no cambia; el reintento en segundo plano completa sin duplicar', async () => {
      const p = await nuevoPedido([{ id_producto: 2, cantidad: 3 }]);
      await post(url(p, '/confirmar'));
      const antes = inventarios.stock.get('1:2')!;
      inventarios.modo = 'caido';
      const r = await post(url(p, '/despachar'));
      inventarios.modo = 'ok';
      expect(r.statusCode).toBe(503);
      expect(r.json().detail).toMatch(/quedó en cola/);
      const det = (await get(url(p))).json();
      expect(det.estado).toBe('CONFIRMADO');
      expect(det.despacho_pendiente).not.toBeNull();
      expect((await post(url(p, '/anular'))).statusCode).toBe(409); // despacho en curso

      await admin.query(`UPDATE app_outbox SET proximo_intento = now() WHERE clave_idempotencia = $1`, [
        `pedido:${p.id_sede}:${p.id_pedido}:despacho`,
      ]);
      expect(await saga().procesarPendientes()).toBeGreaterThanOrEqual(1);
      expect(await estadoDe(p)).toBe('DESPACHADO');
      expect(inventarios.stock.get('1:2')).toBe(antes - 3);
    });

    it('stock insuficiente al despachar → 409, el pedido sigue CONFIRMADO y se puede reintentar', async () => {
      const p = await nuevoPedido([{ id_producto: 3, cantidad: 2 }]);
      await post(url(p, '/confirmar'));
      inventarios.stock.set('1:3', 1); // alguien vendió entre medias (no hay reservas)
      const r = await post(url(p, '/despachar'));
      expect(r.statusCode).toBe(409);
      expect(r.json().detail).toMatch(/Stock insuficiente/);
      expect(await estadoDe(p)).toBe('CONFIRMADO');
      inventarios.stock.set('1:3', 5);
      expect((await post(url(p, '/despachar'))).json().estado).toBe('DESPACHADO');
      expect(inventarios.stock.get('1:3')).toBe(3);
    });

    it('fallo del commit local tras el movimiento → el reintento no descuenta dos veces', async () => {
      const p = await nuevoPedido([{ id_producto: 1, cantidad: 4 }]);
      await post(url(p, '/confirmar'));
      const antes = inventarios.stock.get('1:1')!;
      fallas.fallarAntesDeConfirmar = 1;
      expect((await post(url(p, '/despachar'))).statusCode).toBe(500);
      expect(await estadoDe(p)).toBe('CONFIRMADO');
      expect(inventarios.stock.get('1:1')).toBe(antes - 4);
      const r = await post(url(p, '/despachar'));
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().estado).toBe('DESPACHADO');
      expect(inventarios.stock.get('1:1')).toBe(antes - 4);
    });
  });

  describe('devoluciones', () => {
    let p: { id_sede: number; id_pedido: number; total: string };
    beforeAll(async () => {
      p = await nuevoPedido([
        { id_producto: 1, cantidad: 3 },
        { id_producto: 2, cantidad: 2 },
      ]);
      await post(url(p, '/confirmar'));
      await post(url(p, '/despachar'));
    });

    it('solo sobre pedidos ENTREGADO', async () => {
      const r = await post(url(p, '/devoluciones'), {
        motivo: 'Cliente cambió de opinión',
        items: [{ id_producto: 1, cantidad: 1, condicion_producto: 'NUEVO' }],
      });
      expect(r.statusCode).toBe(409);
      await post(url(p, '/entregar'));
    });

    it('acumula SOLICITADA + APROBADA: no se devuelve más de lo vendido', async () => {
      const d1 = await post(url(p, '/devoluciones'), {
        motivo: 'Empaque roto',
        items: [
          { id_producto: 1, cantidad: 2, condicion_producto: 'NUEVO' },
          { id_producto: 2, cantidad: 1, condicion_producto: 'AVERIADO' },
        ],
      });
      expect(d1.statusCode, d1.body).toBe(201);
      expect(d1.json()).toMatchObject({ estado: 'SOLICITADA', id_pedido: p.id_pedido });
      const exceso = await post(url(p, '/devoluciones'), {
        motivo: 'Otra',
        items: [{ id_producto: 1, cantidad: 2, condicion_producto: 'NUEVO' }],
      });
      expect(exceso.statusCode).toBe(422);
      expect(exceso.json().errors[0].mensaje).toMatch(/máximo 1/);
      expect(
        (
          await post(url(p, '/devoluciones'), {
            motivo: 'x',
            items: [{ id_producto: 9, cantidad: 1, condicion_producto: 'NUEVO' }],
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await post(url(p, '/devoluciones'), {
            motivo: '  ',
            items: [{ id_producto: 1, cantidad: 1, condicion_producto: 'NUEVO' }],
          })
        ).statusCode,
      ).toBe(400);

      // aprobar: NUEVO vuelve al almacén del pedido, AVERIADO al almacén de devoluciones (6)
      const id = d1.json().id_devolucion;
      expect((await post(`/v1/devoluciones/${id}/aprobar`, {}, 'vendedorSur')).statusCode).toBe(403);
      const n1 = inventarios.stock.get('1:1')!;
      const n6 = inventarios.stock.get('6:2') ?? 0;
      const a = await post(`/v1/devoluciones/${id}/aprobar`);
      expect(a.statusCode, a.body).toBe(200);
      expect(a.json().estado).toBe('APROBADA');
      expect(inventarios.stock.get('1:1')).toBe(n1 + 2);
      expect(inventarios.stock.get('6:2')).toBe(n6 + 1);
      expect(inventarios.llamadas.at(-1)).toMatchObject({
        tipo: 'ENTRADA',
        idempotencyKey: `devolucion:${id}:aprobacion`,
      });
      expect((await post(`/v1/devoluciones/${id}/rechazar`)).statusCode).toBe(409);
      expect((await post(`/v1/devoluciones/${id}/aprobar`)).statusCode).toBe(409);

      // queda 1 und del producto 1: se puede pedir y rechazar
      const d2 = await post(url(p, '/devoluciones'), {
        motivo: 'Faltante',
        items: [{ id_producto: 1, cantidad: 1, condicion_producto: 'INCOMPLETO' }],
      });
      expect(d2.statusCode).toBe(201);
      expect((await post(`/v1/devoluciones/${d2.json().id_devolucion}/rechazar`)).json().estado).toBe(
        'RECHAZADA',
      );

      const det = (await get(url(p))).json();
      expect(det.devoluciones.length).toBeGreaterThanOrEqual(2);
      expect(det.lineas.find((l: { id_producto: number }) => l.id_producto === 1).devuelto).toBe(2);
      const lista = (await get(`/v1/devoluciones?id_pedido=${p.id_pedido}`)).json();
      expect(lista.total).toBe(2);
      expect((await get(`/v1/devoluciones?id_sede=1`, 'vendedorSur')).statusCode).toBe(403);
    });

    it('aprobación con inventarios caído → 503, sigue SOLICITADA; reintento sin duplicar', async () => {
      const q = await nuevoPedido([{ id_producto: 2, cantidad: 1 }]);
      await post(url(q, '/confirmar'));
      await post(url(q, '/despachar'));
      await post(url(q, '/entregar'));
      const d = (
        await post(url(q, '/devoluciones'), {
          motivo: 'Defecto',
          items: [{ id_producto: 2, cantidad: 1, condicion_producto: 'NUEVO' }],
        })
      ).json();
      const antes = inventarios.stock.get('1:2')!;
      inventarios.modo = 'caido';
      expect((await post(`/v1/devoluciones/${d.id_devolucion}/aprobar`)).statusCode).toBe(503);
      inventarios.modo = 'ok';
      const det = (await get(`/v1/devoluciones/${d.id_devolucion}`)).json();
      expect(det.estado).toBe('SOLICITADA');
      expect(det.aprobacion_pendiente).not.toBeNull();
      expect((await post(`/v1/devoluciones/${d.id_devolucion}/rechazar`)).statusCode).toBe(409);
      expect((await post(`/v1/devoluciones/${d.id_devolucion}/aprobar`)).json().estado).toBe('APROBADA');
      expect(inventarios.stock.get('1:2')).toBe(antes + 1);
    });
  });
});
