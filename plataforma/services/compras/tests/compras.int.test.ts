// Pruebas de integración contra una base real (rama `test` de Neon o réplica local de db/04 + db/09).
// TEST_DATABASE_URL_COMPRAS: rol svc_compras. TEST_ADMIN_URL_COMPRAS: neondb_owner, solo para limpiar
// lo que crean las pruebas y para simular el paso del tiempo en los reintentos.
// Catálogo, inventarios e identidad se simulan: así se prueban caídas y fallas parciales de la saga.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import {
  AppError,
  createPool,
  serviceUnavailable,
  sha256Hex,
  signAccessToken,
  todayBogota,
  unprocessable,
  type Rol,
} from '@empresa/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { CatalogoPort, CostoCat, Snapshot } from '../src/clients/catalogo.client';
import type { InventariosPort, MovimientoBody } from '../src/clients/inventarios.client';
import type { IdentidadPort } from '../src/clients/identidad.client';
import type { RecepcionesService } from '../src/services/recepciones.service';
import { fusionarLineas, sumarDias } from '../src/services/ordenes.service';

const DB = process.env.TEST_DATABASE_URL_COMPRAS;
const ADMIN = process.env.TEST_ADMIN_URL_COMPRAS;
const JWT = 'j'.repeat(48);
const SERVICE_TOKEN = 's'.repeat(32);

const SEDES = ['', 'Sede Norte', 'Sede Sur', 'Sede Occidente', 'Centro de Distribucion'];
/** Relación ficticia producto → proveedor para el doble de catálogo: proveedor ((id-1) % 10) + 1. */
const proveedorDe = (idProducto: number) => ((idProducto - 1) % 10) + 1;

class CatalogoFalso implements CatalogoPort {
  caido = false;
  async snapshot(): Promise<Snapshot> {
    if (this.caido) throw serviceUnavailable('El servicio de catálogo no respondió.');
    return {
      almacenes: new Map(
        [
          [1, 1, 'Almacen Norte Principal'],
          [2, 2, 'Almacen Sur Principal'],
          [3, 3, 'Almacen Occidente Principal'],
          [4, 4, 'CD Principal Bodega Central'],
          [5, 4, 'CD Mayorista'],
          [6, 4, 'CD Devoluciones y Mermas'],
        ].map(([id, sede, nombre]) => [
          id as number,
          {
            id_almacen: id as number,
            id_sede: sede as number,
            sede: SEDES[sede as number]!,
            nombre: nombre as string,
            tipo_almacen: id === 6 ? 'DEVOLUCIONES' : 'PRINCIPAL',
            estado: id === 5 ? 'INACTIVO' : 'ACTIVO',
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
            estado: g <= 76 ? 'ACTIVO' : 'INACTIVO',
          },
        ]),
      ),
      proveedores: new Map(
        Array.from({ length: 10 }, (_, i) => i + 1).map((p) => [
          p,
          {
            id_proveedor: p,
            identificacion: `900${p}`,
            razon_social: `Proveedor ${p} SAS`,
            ciudad: 'Bogota',
            estado: p === 10 ? 'INACTIVO' : 'ACTIVO',
          },
        ]),
      ),
    };
  }
  invalidate() {}
  async costos(idProveedor: number, ids: number[]): Promise<CostoCat[]> {
    return ids
      .filter((id) => proveedorDe(id) === idProveedor)
      .map((id) => ({
        id_producto: id,
        id_proveedor: idProveedor,
        costo_referencia: (Math.round((15000 + id * 2300) * 0.65 * 100) / 100).toFixed(2),
        plazo_entrega_dias: 5,
      }));
  }
}

/** Doble de inventarios con la misma semántica de idempotencia que el servicio real. */
class InventariosFalso implements InventariosPort {
  modo: 'ok' | 'caido' | 'rechaza' = 'ok';
  llamadas: MovimientoBody[] = [];
  aplicadas = new Map<string, string>();
  stock = new Map<string, number>();
  async movimiento(b: MovimientoBody) {
    this.llamadas.push(b);
    if (this.modo === 'caido') throw serviceUnavailable('El servicio inventarios no respondió.');
    if (this.modo === 'rechaza') throw unprocessable('El producto 999 no existe en catálogo.');
    const hash = sha256Hex(JSON.stringify(b.items));
    const previa = this.aplicadas.get(b.idempotencyKey);
    if (previa) {
      if (previa !== hash) throw new AppError(422, 'Clave reutilizada', 'otra solicitud');
      return { repetida: true };
    }
    this.aplicadas.set(b.idempotencyKey, hash);
    for (const i of b.items) {
      const k = `${i.id_almacen}:${i.id_producto}`;
      this.stock.set(k, (this.stock.get(k) ?? 0) + i.cantidad);
    }
    return { ok: true };
  }
}

class IdentidadFalsa implements IdentidadPort {
  async empleados(ids: number[]) {
    return new Map(
      ids.map((id) => [
        id,
        {
          id_empleado: id,
          id_sede: 1,
          nombre_completo: `Empleado ${id}`,
          cargo: 'Compras',
          estado: 'ACTIVO',
        },
      ]),
    );
  }
}

describe('reglas puras', () => {
  it('fusiona líneas repetidas y exige el mismo costo', () => {
    expect(
      fusionarLineas([
        { id_producto: 2, cantidad: 3 },
        { id_producto: 1, cantidad: 1, costo_unitario: '10.00' },
        { id_producto: 2, cantidad: 4 },
      ]),
    ).toEqual([
      { id_producto: 1, cantidad: 1, costo_unitario: '10.00' },
      { id_producto: 2, cantidad: 7 },
    ]);
    expect(() =>
      fusionarLineas([
        { id_producto: 1, cantidad: 1, costo_unitario: '10' },
        { id_producto: 1, cantidad: 1, costo_unitario: '11' },
      ]),
    ).toThrow(/costos distintos/);
  });
  it('suma días sin desfases de zona', () => {
    expect(sumarDias('2026-12-30', 5)).toBe('2027-01-04');
  });
});

describe.skipIf(!DB || !ADMIN)('compras (integración)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin: pg.Client;
  const pool = DB ? createPool({ connectionString: DB }) : undefined;
  const catalogo = new CatalogoFalso();
  const inventarios = new InventariosFalso();
  const fallas = { fallarAntesDeConfirmar: 0 };
  const tokens: Partial<Record<string, string>> = {};
  let maxOrden = 0;
  let maxRecepcion = 0;
  const hoy = todayBogota();

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN });
    await admin.connect();
    maxOrden = Number(
      (await admin.query('SELECT coalesce(max(id_orden_compra),0) AS m FROM ordenes_compra')).rows[0].m,
    );
    maxRecepcion = Number(
      (await admin.query('SELECT coalesce(max(id_recepcion),0) AS m FROM recepciones_compra')).rows[0].m,
    );
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL_COMPRAS: DB!,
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
      ['auditor', 'AUDITOR', 6, 2],
      ['inventario', 'INVENTARIO', 7, 2],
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
      await admin.query('DELETE FROM detalle_recepcion WHERE id_recepcion > $1', [maxRecepcion]);
      await admin.query('DELETE FROM recepciones_compra WHERE id_recepcion > $1', [maxRecepcion]);
      await admin.query('DELETE FROM detalle_orden_compra WHERE id_orden_compra > $1', [maxOrden]);
      await admin.query('DELETE FROM ordenes_compra WHERE id_orden_compra > $1', [maxOrden]);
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
  const get = (url: string, k = 'compras') => app.inject({ method: 'GET', url, headers: h(k) });
  const post = (url: string, payload: unknown, k = 'compras', extra: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload: payload as object, headers: h(k, extra) });
  const recepciones = () => (app as unknown as { recepciones: RecepcionesService }).recepciones;

  /** Orden nueva de proveedor 1: producto 1 (10 und) y 11 (5 und). */
  const nuevaOrden = async () => {
    const r = await post('/v1/ordenes', {
      id_proveedor: 1,
      id_almacen_destino: 4,
      items: [
        { id_producto: 1, cantidad: 10 },
        { id_producto: 11, cantidad: 5 },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().id_orden_compra as number;
  };
  const estadoOrden = async (id: number) =>
    (await admin.query('SELECT estado FROM ordenes_compra WHERE id_orden_compra = $1', [id])).rows[0].estado;
  const nRecepciones = async (id: number) =>
    Number(
      (await admin.query('SELECT count(*) AS n FROM recepciones_compra WHERE id_orden_compra = $1', [id]))
        .rows[0].n,
    );

  describe('lectura', () => {
    it('lista las 60 órdenes sembradas con proveedor, almacén y total', async () => {
      const r = await get('/v1/ordenes?pageSize=100');
      expect(r.statusCode).toBe(200);
      const p = r.json();
      expect(p.total).toBeGreaterThanOrEqual(60);
      const o = p.data.find((x: { id_orden_compra: number }) => x.id_orden_compra === 1);
      expect(o).toMatchObject({ proveedor: 'Proveedor 1 SAS', lineas: 2, estado: expect.any(String) });
      expect(typeof o.total).toBe('string');
    });

    it('filtra por estado, abiertas y número de orden', async () => {
      expect((await get('/v1/ordenes?estado=PARCIAL')).json().total).toBe(5);
      expect((await get('/v1/ordenes?estado=CANCELADA')).json().total).toBe(5);
      expect((await get('/v1/ordenes?abiertas=true')).json().total).toBe(10);
      const q = (await get('/v1/ordenes?q=%2312')).json();
      expect(q.data.map((o: { id_orden_compra: number }) => o.id_orden_compra)).toContain(12);
      expect((await get('/v1/ordenes?sort=-total&pageSize=1')).statusCode).toBe(200);
      expect((await get('/v1/ordenes?sort=password')).statusCode).toBe(400);
    });

    it('detalle de una orden PARCIAL: recibido la mitad y lo pendiente', async () => {
      const id = (
        await admin.query(`SELECT min(id_orden_compra) AS id FROM ordenes_compra WHERE estado = 'PARCIAL'`)
      ).rows[0].id;
      const d = (await get(`/v1/ordenes/${id}`)).json();
      expect(d.estado).toBe('PARCIAL');
      expect(d.empleado).toBe('Empleado 3');
      expect(d.recepciones).toHaveLength(1);
      for (const l of d.lineas) {
        expect(l.cantidad_recibida).toBe(Math.floor(l.cantidad_solicitada / 2));
        expect(l.cantidad_pendiente).toBe(l.cantidad_solicitada - l.cantidad_recibida);
      }
      expect((await get('/v1/ordenes/99999')).statusCode).toBe(404);
    });

    it('compras pendientes desde vista_compras_pendientes', async () => {
      const r = (await get('/v1/ordenes/pendientes?pageSize=100')).json();
      expect(r.total).toBe(20); // 5 EMITIDA + 5 PARCIAL, 2 líneas cada una
      expect(r.unidades_pendientes).toBeGreaterThan(0);
      expect(r.data[0]).toMatchObject({ sku: expect.stringMatching(/^SKU-/), proveedor: expect.any(String) });
    });
  });

  describe('permisos (matriz de compras)', () => {
    it('VENDEDOR e INVENTARIO no leen; AUDITOR y GERENCIA leen pero no escriben; sin token 401', async () => {
      expect((await get('/v1/ordenes', 'vendedor')).statusCode).toBe(403);
      expect((await get('/v1/ordenes', 'inventario')).statusCode).toBe(403);
      expect((await get('/v1/ordenes', 'auditor')).statusCode).toBe(200);
      expect((await get('/v1/ordenes', 'gerencia')).statusCode).toBe(200);
      const body = { id_proveedor: 1, id_almacen_destino: 4, items: [{ id_producto: 1, cantidad: 1 }] };
      expect((await post('/v1/ordenes', body, 'auditor')).statusCode).toBe(403);
      expect((await post('/v1/ordenes', body, 'gerencia')).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: '/v1/ordenes' })).statusCode).toBe(401);
    });
  });

  describe('creación', () => {
    it('toma el costo de referencia, el empleado del token y la fecha de hoy; fusiona líneas', async () => {
      const r = await post('/v1/ordenes', {
        id_proveedor: 1,
        id_almacen_destino: 4,
        items: [
          { id_producto: 1, cantidad: 4 },
          { id_producto: 21, cantidad: 2, costo_unitario: '1000.50' },
          { id_producto: 1, cantidad: 6 },
        ],
      });
      expect(r.statusCode, r.body).toBe(201);
      const o = r.json();
      expect(o).toMatchObject({
        estado: 'EMITIDA',
        id_empleado: 3,
        fecha_orden: hoy,
        fecha_estimada: sumarDias(hoy, 5),
      });
      const l1 = o.lineas.find((l: { id_producto: number }) => l.id_producto === 1);
      expect(l1).toMatchObject({
        cantidad_solicitada: 10,
        costo_unitario: '11245.00',
        subtotal: '112450.00',
      });
      expect(o.total).toBe('114451.00'); // 112450 + 2 × 1000.50
    });

    it('422: producto INACTIVO, proveedor inexistente o inactivo, almacén inactivo, costo faltante, fecha pasada', async () => {
      const base = { id_proveedor: 7, id_almacen_destino: 4 };
      const r77 = await post('/v1/ordenes', { ...base, items: [{ id_producto: 77, cantidad: 1 }] });
      expect(r77.statusCode).toBe(422);
      expect(r77.json().errors[0].mensaje).toMatch(/SKU-0077 está INACTIVO/);
      expect(
        (await post('/v1/ordenes', { ...base, id_proveedor: 99, items: [{ id_producto: 7, cantidad: 1 }] }))
          .statusCode,
      ).toBe(422);
      expect(
        (await post('/v1/ordenes', { ...base, id_proveedor: 10, items: [{ id_producto: 10, cantidad: 1 }] }))
          .statusCode,
      ).toBe(422);
      expect(
        (
          await post('/v1/ordenes', {
            ...base,
            id_almacen_destino: 5,
            items: [{ id_producto: 7, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(422);
      const sinCosto = await post('/v1/ordenes', { ...base, items: [{ id_producto: 8, cantidad: 1 }] });
      expect(sinCosto.statusCode).toBe(422);
      expect(sinCosto.json().errors[0].mensaje).toMatch(/indique el costo/);
      expect(
        (
          await post('/v1/ordenes', {
            ...base,
            fecha_estimada: '2020-01-01',
            items: [{ id_producto: 7, cantidad: 1 }],
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (await post('/v1/ordenes', { ...base, items: [{ id_producto: 7, cantidad: 0 }] })).statusCode,
      ).toBe(400);
      expect(
        (
          await post('/v1/ordenes', {
            ...base,
            items: [{ id_producto: 7, cantidad: 1, costo_unitario: '1,5' }],
          })
        ).statusCode,
      ).toBe(400);
    });

    it('Idempotency-Key: el doble envío devuelve la misma orden; otro cuerpo con la misma clave → 422', async () => {
      const body = { id_proveedor: 2, id_almacen_destino: 1, items: [{ id_producto: 2, cantidad: 3 }] };
      const k = { 'idempotency-key': 'prueba-orden-0001' };
      const a = await post('/v1/ordenes', body, 'compras', k);
      const b = await post('/v1/ordenes', body, 'compras', k);
      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect(b.headers['idempotent-replayed']).toBe('true');
      expect(b.json().id_orden_compra).toBe(a.json().id_orden_compra);
      const c = await post(
        '/v1/ordenes',
        { ...body, items: [{ id_producto: 2, cantidad: 4 }] },
        'compras',
        k,
      );
      expect(c.statusCode).toBe(422);
      // La misma cadena de otro usuario es otra clave.
      const d = await post('/v1/ordenes', body, 'admin', k);
      expect(d.json().id_orden_compra).not.toBe(a.json().id_orden_compra);
      expect((await post('/v1/ordenes', body, 'compras', { 'idempotency-key': 'corta' })).statusCode).toBe(
        422,
      );
    });
  });

  describe('cancelación', () => {
    it('solo desde EMITIDA', async () => {
      const id = await nuevaOrden();
      const r = await post(`/v1/ordenes/${id}/cancelar`, {});
      expect(r.statusCode).toBe(200);
      expect(r.json().estado).toBe('CANCELADA');
      expect((await post(`/v1/ordenes/${id}/cancelar`, {})).statusCode).toBe(409);
      const parcial = (
        await admin.query(`SELECT min(id_orden_compra) AS id FROM ordenes_compra WHERE estado = 'PARCIAL'`)
      ).rows[0].id;
      const p = await post(`/v1/ordenes/${parcial}/cancelar`, {});
      expect(p.statusCode).toBe(409);
      expect(p.json().detail).toMatch(/ya tiene recepciones/);
      expect(
        (await post(`/v1/ordenes/${id}/recepciones`, { items: [{ id_producto: 1, cantidad_recibida: 1 }] }))
          .statusCode,
      ).toBe(409);
    });
  });

  describe('recepciones (saga con inventarios)', () => {
    it('parcial y luego completa: estados, entrada en el almacén destino y clave determinista', async () => {
      const id = await nuevaOrden();
      const r1 = await post(`/v1/ordenes/${id}/recepciones`, {
        items: [
          { id_producto: 1, cantidad_recibida: 4 },
          { id_producto: 11, cantidad_recibida: 0 },
        ],
      });
      expect(r1.statusCode, r1.body).toBe(201);
      expect(r1.json().orden).toMatchObject({ estado: 'PARCIAL', unidades_recibidas: 4, progreso: 27 });
      const ultima = inventarios.llamadas.at(-1)!;
      expect(ultima).toMatchObject({
        tipo: 'ENTRADA',
        idempotencyKey: `recepcion:${id}:1`,
        referencia: `orden:${id}:recepcion:1`,
        items: [{ id_almacen: 4, id_producto: 1, cantidad: 4 }],
      });
      expect(r1.json().orden.recepciones[0]).toMatchObject({ estado: 'PARCIAL', fecha_recepcion: hoy });

      const r2 = await post(`/v1/ordenes/${id}/recepciones`, {
        items: [
          { id_producto: 1, cantidad_recibida: 6 },
          { id_producto: 11, cantidad_recibida: 5 },
        ],
      });
      expect(r2.statusCode).toBe(201);
      expect(r2.json().orden).toMatchObject({ estado: 'RECIBIDA', progreso: 100 });
      expect(r2.json().orden.recepciones[1].estado).toBe('COMPLETA');
      expect(inventarios.llamadas.at(-1)!.idempotencyKey).toBe(`recepcion:${id}:2`);
      expect(
        (await post(`/v1/ordenes/${id}/recepciones`, { items: [{ id_producto: 1, cantidad_recibida: 1 }] }))
          .statusCode,
      ).toBe(409);
    });

    it('422 si se recibe más de lo pendiente o un producto ajeno; nada cambia y no se llama a inventarios', async () => {
      const id = await nuevaOrden();
      const antes = inventarios.llamadas.length;
      const r = await post(`/v1/ordenes/${id}/recepciones`, {
        items: [{ id_producto: 1, cantidad_recibida: 11 }],
      });
      expect(r.statusCode).toBe(422);
      expect(r.json().errors[0].mensaje).toMatch(/Pendiente 10/);
      expect(
        (await post(`/v1/ordenes/${id}/recepciones`, { items: [{ id_producto: 2, cantidad_recibida: 1 }] }))
          .statusCode,
      ).toBe(422);
      expect(
        (await post(`/v1/ordenes/${id}/recepciones`, { items: [{ id_producto: 1, cantidad_recibida: 0 }] }))
          .statusCode,
      ).toBe(422);
      expect(inventarios.llamadas.length).toBe(antes);
      expect(await estadoOrden(id)).toBe('EMITIDA');
      expect(
        (await post(`/v1/ordenes/99999/recepciones`, { items: [{ id_producto: 1, cantidad_recibida: 1 }] }))
          .statusCode,
      ).toBe(404);
    });

    it('inventarios caído → 503 y la orden no cambia; el reintento en segundo plano la completa una sola vez', async () => {
      const id = await nuevaOrden();
      inventarios.modo = 'caido';
      const items = [{ id_producto: 1, cantidad_recibida: 3 }];
      const r = await post(`/v1/ordenes/${id}/recepciones`, { items });
      expect(r.statusCode).toBe(503);
      expect(r.json().detail).toMatch(/la orden no cambió/);
      expect(await estadoOrden(id)).toBe('EMITIDA');
      expect(await nRecepciones(id)).toBe(0);
      const d = (await get(`/v1/ordenes/${id}`)).json();
      expect(d.recepcion_en_proceso).toMatchObject({ intentos: 1, items: [{ id_producto: 1, cantidad: 3 }] });

      // Otra recepción con otras cantidades mientras la anterior sigue sin confirmar → 409.
      expect(
        (await post(`/v1/ordenes/${id}/recepciones`, { items: [{ id_producto: 1, cantidad_recibida: 2 }] }))
          .statusCode,
      ).toBe(409);
      // Mientras tanto no se puede cancelar.
      expect((await post(`/v1/ordenes/${id}/cancelar`, {})).statusCode).toBe(409);

      inventarios.modo = 'ok';
      await admin.query(`UPDATE app_outbox SET proximo_intento = now() WHERE clave_idempotencia = $1`, [
        `recepcion:${id}:1`,
      ]);
      expect(await recepciones().procesarPendientes()).toBe(1);
      expect(await estadoOrden(id)).toBe('PARCIAL');
      expect(await nRecepciones(id)).toBe(1);
      expect(inventarios.aplicadas.has(`recepcion:${id}:1`)).toBe(true);
      expect((await get(`/v1/ordenes/${id}`)).json().recepcion_en_proceso).toBeNull();
      // Nada más pendiente: un segundo pase no hace nada.
      await admin.query(`UPDATE app_outbox SET proximo_intento = now()`);
      expect(await recepciones().procesarPendientes()).toBe(0);
    });

    it('fallo del COMMIT local tras la entrada → el reintento no duplica el stock', async () => {
      const id = await nuevaOrden();
      const clave = `recepcion:${id}:1`;
      const items = [{ id_producto: 11, cantidad_recibida: 5 }];
      const stockAntes = inventarios.stock.get('4:11') ?? 0;
      fallas.fallarAntesDeConfirmar = 1;
      const r = await post(`/v1/ordenes/${id}/recepciones`, { items });
      expect(r.statusCode).toBe(500);
      expect(inventarios.stock.get('4:11')).toBe(stockAntes + 5); // la entrada sí ocurrió
      expect(await estadoOrden(id)).toBe('EMITIDA');
      const ev = (await admin.query('SELECT estado FROM app_outbox WHERE clave_idempotencia = $1', [clave]))
        .rows[0];
      expect(ev.estado).toBe('PENDIENTE');

      // El usuario reintenta con las mismas cantidades: misma clave, inventarios repite la respuesta.
      const r2 = await post(`/v1/ordenes/${id}/recepciones`, { items });
      expect(r2.statusCode, r2.body).toBe(201);
      expect(inventarios.llamadas.filter((l) => l.idempotencyKey === clave)).toHaveLength(2);
      expect(inventarios.stock.get('4:11')).toBe(stockAntes + 5); // sin duplicar
      expect(await nRecepciones(id)).toBe(1);
      expect(
        r2.json().orden.lineas.find((l: { id_producto: number }) => l.id_producto === 11).cantidad_pendiente,
      ).toBe(0);
    });

    it('rechazo definitivo de inventarios → 422, paso FALLIDO y la clave se reutiliza en el siguiente intento', async () => {
      const id = await nuevaOrden();
      inventarios.modo = 'rechaza';
      const r = await post(`/v1/ordenes/${id}/recepciones`, {
        items: [{ id_producto: 1, cantidad_recibida: 1 }],
      });
      expect(r.statusCode).toBe(422);
      expect(await estadoOrden(id)).toBe('EMITIDA');
      expect(
        (
          await admin.query('SELECT estado FROM app_outbox WHERE clave_idempotencia = $1', [
            `recepcion:${id}:1`,
          ])
        ).rows[0].estado,
      ).toBe('FALLIDO');
      inventarios.modo = 'ok';
      const r2 = await post(`/v1/ordenes/${id}/recepciones`, {
        items: [{ id_producto: 1, cantidad_recibida: 2 }],
      });
      expect(r2.statusCode).toBe(201);
      expect(inventarios.llamadas.at(-1)!.idempotencyKey).toBe(`recepcion:${id}:1`);
    });

    it('doble envío simultáneo con las mismas cantidades → una sola recepción', async () => {
      const id = await nuevaOrden();
      const body = { items: [{ id_producto: 1, cantidad_recibida: 2 }] };
      const rs = await Promise.all([
        post(`/v1/ordenes/${id}/recepciones`, body),
        post(`/v1/ordenes/${id}/recepciones`, body),
      ]);
      expect(rs.map((r) => r.statusCode).sort()).toEqual([201, 201]);
      expect(await nRecepciones(id)).toBe(1);
      expect(rs.some((r) => r.headers['idempotent-replayed'] === 'true')).toBe(true);
    });

    it('Idempotency-Key en recepciones: repetir devuelve la misma recepción', async () => {
      const id = await nuevaOrden();
      const body = { items: [{ id_producto: 11, cantidad_recibida: 1 }] };
      const k = { 'idempotency-key': 'prueba-recepcion-0001' };
      const a = await post(`/v1/ordenes/${id}/recepciones`, body, 'compras', k);
      const b = await post(`/v1/ordenes/${id}/recepciones`, body, 'compras', k);
      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect(b.headers['idempotent-replayed']).toBe('true');
      expect(b.json().id_recepcion).toBe(a.json().id_recepcion);
      expect(await nRecepciones(id)).toBe(1);
    });

    it('catálogo caído: lecturas devuelven 503 con mensaje claro', async () => {
      catalogo.caido = true;
      const r = await get('/v1/ordenes');
      catalogo.caido = false;
      expect(r.statusCode).toBe(503);
    });
  });
});
