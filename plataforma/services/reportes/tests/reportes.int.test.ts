// Pruebas de reportes. Las unitarias (CSV, división de consultas, esquemas) no necesitan base.
// Las de integración usan TEST_DATABASE_URL_REPORTES: rol svc_reportes sobre empresa-reportes (solo lectura).
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, signAccessToken, type Rol } from '@empresa/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { aCsv, celdaCsv } from '../src/services/csv';
import { cargarConsultas, dividirPartes } from '../src/services/consultas.service';
import { parsearConsulta } from '../src/services/reportes.service';
import { VISTA_POR_SLUG, VISTAS } from '../src/services/vistas';

const DB = process.env.TEST_DATABASE_URL_REPORTES;
const JWT = 'j'.repeat(48);
const DIR = resolve(__dirname, '../../../db/consultas');

describe('csv', () => {
  it('neutraliza fórmulas solo en texto', () => {
    expect(celdaCsv('=SUM(A1)', false)).toBe("'=SUM(A1)");
    expect(celdaCsv('+57 300', false)).toBe("'+57 300");
    expect(celdaCsv('@cmd', false)).toBe("'@cmd");
    expect(celdaCsv('-1500.00', true)).toBe('-1500.00');
    expect(celdaCsv('-1500.00', false)).toBe("'-1500.00");
    expect(celdaCsv(-3, false)).toBe('-3');
    expect(celdaCsv('a,"b"', false)).toBe('"a,""b"""');
    expect(celdaCsv(null, false)).toBe('');
  });
  it('genera encabezado, BOM y CRLF', () => {
    const csv = aCsv(['a', 'b'], [{ a: 'x', b: '1.50' }], ['b']);
    expect(csv).toBe('﻿a,b\r\nx,1.50\r\n');
  });
});

describe('consultas fijas', () => {
  it('carga las 20 del manifiesto; Q18 tiene dos partes', () => {
    const cs = cargarConsultas(DIR);
    expect(cs.map((c) => c.n)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(cs.find((c) => c.n === 18)!.partes.map((p) => p.id)).toEqual(['Q18a', 'Q18b']);
    for (const c of cs) {
      expect(c.partes.length).toBeGreaterThan(0);
      for (const p of c.partes) expect(p.sql).toMatch(/^\s*(WITH|SELECT)\b/i);
    }
  });
  it('divide por encabezados y quita el ; final', () => {
    const p = dividirPartes('-- Q01: Uno\nSELECT 1;\n', 1, 'x');
    expect(p).toEqual([{ id: 'Q01', titulo: 'Uno', sql: 'SELECT 1' }]);
  });
});

describe('filtros de reportes', () => {
  const v = VISTA_POR_SLUG.get('alertas-reabastecimiento')!;
  it('rechaza filtros fuera de la lista blanca', () => {
    expect(() => parsearConsulta(v, { 'id_sede; DROP': '1' })).toThrow(/filtros/);
    expect(() => parsearConsulta(v, { nivel_alerta: 'OTRO' })).toThrow();
  });
  it('acepta y convierte los permitidos', () => {
    const c = parsearConsulta(v, { id_sede: '2', nivel_alerta: 'AGOTADO', pageSize: '5' });
    expect(c.filtros).toEqual({ id_sede: 2, nivel_alerta: 'AGOTADO' });
    expect(c.pageSize).toBe(5);
  });
});

describe.skipIf(!DB)('reportes (integración)', () => {
  const pool = createPool({ connectionString: DB ?? 'postgresql://x@localhost/x' });
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tokens: Partial<Record<Rol, string>> = {};
  const get = (url: string, rol: Rol = 'GERENCIA') =>
    app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokens[rol]}` } });

  beforeAll(async () => {
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL_REPORTES: DB!,
        JWT_SECRET: JWT,
        INTERNAL_SERVICE_TOKEN: 's'.repeat(32),
        CONSULTAS_DIR: DIR,
      }),
      { pool },
    );
    const roles: Rol[] = ['ADMINISTRADOR', 'GERENCIA', 'AUDITOR', 'VENDEDOR', 'INVENTARIO', 'COMPRAS'];
    for (const [i, rol] of roles.entries())
      tokens[rol] = await signAccessToken(
        { sub: String(i + 1), rol, id_empleado: i + 1, id_sede: 1, nombre: rol, usuario: `u${i}` },
        JWT,
      );
  });
  afterAll(async () => {
    await app?.close();
    await pool.end();
  });

  it('solo ADMINISTRADOR, GERENCIA y AUDITOR leen reportes', async () => {
    for (const rol of ['ADMINISTRADOR', 'GERENCIA', 'AUDITOR'] as Rol[])
      expect((await get('/v1/corporativo', rol)).statusCode).toBe(200);
    for (const rol of ['VENDEDOR', 'INVENTARIO', 'COMPRAS'] as Rol[])
      expect((await get('/v1/corporativo', rol)).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/v1/corporativo' })).statusCode).toBe(401);
  });

  it('las 10 vistas responden con página y fecha de corte', async () => {
    for (const v of VISTAS) {
      const r = await get(`/v1/${v.slug}?pageSize=5`);
      expect(r.statusCode, v.slug).toBe(200);
      const b = r.json();
      expect(b.fecha_corte).toBe('2026-10-31');
      expect(b.data.length).toBeLessThanOrEqual(5);
      expect(b.columnas).toEqual(v.columnas);
      if (b.data[0]) expect(Object.keys(b.data[0])).toEqual(v.columnas);
    }
  });

  it('filtra, busca y ordena con listas blancas', async () => {
    const r = await get('/v1/inventario-por-sede?id_sede=2&sort=-existencia_actual&pageSize=50');
    const b = r.json();
    expect(b.data.every((f: { id_sede: number }) => f.id_sede === 2)).toBe(true);
    const ex = b.data.map((f: { existencia_actual: number }) => f.existencia_actual);
    expect(ex).toEqual([...ex].sort((a: number, c: number) => c - a));
    expect((await get('/v1/inventario-por-sede?sort=password_hash')).statusCode).toBe(400);
    expect((await get('/v1/inventario-por-sede?sort=1;select')).statusCode).toBe(400);
    expect((await get('/v1/inventario-por-sede?id_sede=abc')).statusCode).toBe(400);
    expect((await get('/v1/inventario-por-sede?estado=X')).statusCode).toBe(400);
    const q = (await get('/v1/inventario-por-sede?q=SKU-0001&pageSize=50')).json();
    expect(q.total).toBeGreaterThan(0);
    expect(q.data.every((f: { sku: string }) => f.sku.startsWith('SKU-0001'))).toBe(true);
    const pct = (await get('/v1/inventario-por-sede?q=%25')).json();
    expect(pct.total).toBe(0); // % es literal, no comodín
    const per = (await get('/v1/ventas-mensuales?periodo_desde=2026-10&periodo_hasta=2026-10')).json();
    expect(per.data.every((f: { periodo: string }) => f.periodo === '2026-10')).toBe(true);
  });

  it('el dinero llega como string decimal', async () => {
    const b = (await get('/v1/corporativo')).json();
    expect(typeof b.data[0].total_facturado).toBe('string');
    expect(b.data[0].total_facturado).toMatch(/^-?\d+(\.\d+)?$/);
  });

  it('exporta CSV con BOM y nombre de archivo', async () => {
    const r = await get('/v1/alertas-reabastecimiento?format=csv&id_sede=4');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.headers['content-disposition']).toMatch(/alertas-reabastecimiento-2026-10-31\.csv/);
    const lineas = r.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lineas[0]).toBe(VISTA_POR_SLUG.get('alertas-reabastecimiento')!.columnas.join(','));
    expect(lineas.length).toBeGreaterThan(1);
  });

  it('lista las consultas y ejecuta Q18 con dos resultados', async () => {
    const l = (await get('/v1/consultas')).json();
    expect(l.data).toHaveLength(20);
    const r = await app.inject({
      method: 'POST',
      url: '/v1/consultas/18/ejecutar',
      headers: { authorization: `Bearer ${tokens.AUDITOR}` },
    });
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.resultados.map((x: { id: string }) => x.id)).toEqual(['Q18a', 'Q18b']);
    expect(b.resultados[1].columnas).toEqual(['total_productos_compartidos']);
    expect(b.sql).toContain('INTERSECT');
  });

  it('las 20 consultas corren en solo lectura sin error', async () => {
    for (let n = 1; n <= 20; n++) {
      const r = await app.inject({
        method: 'POST',
        url: `/v1/consultas/${n}/ejecutar`,
        headers: { authorization: `Bearer ${tokens.GERENCIA}` },
      });
      expect(r.statusCode, `Q${n}`).toBe(200);
    }
  }, 120_000);

  it('rechaza números fuera de 1..20 y no acepta SQL', async () => {
    const post = (url: string, payload?: unknown) =>
      app.inject({
        method: 'POST',
        url,
        payload: payload as object,
        headers: { authorization: `Bearer ${tokens.ADMINISTRADOR}` },
      });
    expect((await post('/v1/consultas/21/ejecutar')).statusCode).toBe(400);
    expect((await post('/v1/consultas/0/ejecutar')).statusCode).toBe(400);
    const r = await post('/v1/consultas/1/ejecutar', { sql: 'DELETE FROM x' });
    expect(r.statusCode).toBe(200);
    expect(r.json().n).toBe(1);
  });

  it('la conexión del laboratorio es de solo lectura', async () => {
    const { withTransaction } = await import('@empresa/shared');
    await expect(
      withTransaction(pool, (c) => c.query('CREATE TEMP TABLE t_x (a int)'), { readOnly: true }),
    ).rejects.toThrow(/read-only/);
  });
});
