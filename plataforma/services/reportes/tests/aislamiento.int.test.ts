// Aislamiento y mínimo privilegio de los roles de servicio (db/09_service_roles_neon.sql), contra la réplica.
// Cada caso se salta si falta su TEST_DATABASE_URL_*. Ninguno escribe: las sentencias usan WHERE false
// y el permiso se valida antes de ejecutar, así que un "permission denied" demuestra la restricción.
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const URLS = {
  reportes: process.env.TEST_DATABASE_URL_REPORTES,
  identidad: process.env.TEST_DATABASE_URL_IDENTIDAD,
  ventas: process.env.TEST_DATABASE_URL_VENTAS,
  compras: process.env.TEST_DATABASE_URL_COMPRAS,
  inventarios: process.env.TEST_DATABASE_URL_INVENTARIOS,
} as const;

const clientes: pg.Client[] = [];
async function con(url: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  clientes.push(c);
  return c;
}
afterAll(async () => {
  await Promise.all(clientes.map((c) => c.end()));
});

const DENEGADO = /permission denied|read-only/;

describe.skipIf(!URLS.reportes)('svc_reportes: solo lectura y sin contraseñas', () => {
  it('no ve password_hash de identidad (privilegio por columna)', async () => {
    const c = await con(URLS.reportes!);
    await expect(c.query('SELECT password_hash FROM fdw_identidad.usuarios LIMIT 1')).rejects.toThrow(
      DENEGADO,
    );
    const ok = await c.query('SELECT nombre_usuario FROM fdw_identidad.usuarios LIMIT 1');
    expect(ok.rowCount).toBe(1);
  });
  it('no puede escribir en las tablas foráneas ni crear objetos', async () => {
    const c = await con(URLS.reportes!);
    await expect(c.query('DELETE FROM fdw_ventas.pagos WHERE false')).rejects.toThrow(DENEGADO);
    await expect(
      c.query('UPDATE fdw_inventarios.inventarios SET existencia_actual = 0 WHERE false'),
    ).rejects.toThrow(DENEGADO);
    await expect(c.query('CREATE TABLE public.t_intruso (a int)')).rejects.toThrow(DENEGADO);
  });
});

describe.skipIf(!URLS.identidad)('svc_identidad: sin borrados y auditoría de solo anexar', () => {
  it('no borra usuarios ni modifica la auditoría', async () => {
    const c = await con(URLS.identidad!);
    await expect(c.query('DELETE FROM usuarios WHERE false')).rejects.toThrow(DENEGADO);
    await expect(c.query('UPDATE auditoria_accesos SET accion = accion WHERE false')).rejects.toThrow(
      DENEGADO,
    );
    await expect(c.query('DELETE FROM auditoria_accesos WHERE false')).rejects.toThrow(DENEGADO);
  });
});

describe.skipIf(!URLS.ventas)('svc_ventas: sin borrados físicos', () => {
  it('no borra pedidos, pagos ni devoluciones', async () => {
    const c = await con(URLS.ventas!);
    for (const t of ['pedidos_venta', 'pagos', 'devoluciones'])
      await expect(c.query(`DELETE FROM ${t} WHERE false`), t).rejects.toThrow(DENEGADO);
  });
});

describe.skipIf(!URLS.compras)('svc_compras: sin borrados físicos', () => {
  it('no borra órdenes ni recepciones', async () => {
    const c = await con(URLS.compras!);
    for (const t of ['ordenes_compra', 'recepciones_compra'])
      await expect(c.query(`DELETE FROM ${t} WHERE false`), t).rejects.toThrow(DENEGADO);
  });
});

describe.skipIf(!URLS.inventarios)('svc_inventarios: el stock solo cambia por actualización', () => {
  it('no borra inventarios ni transferencias', async () => {
    const c = await con(URLS.inventarios!);
    for (const t of ['inventarios', 'transferencias'])
      await expect(c.query(`DELETE FROM ${t} WHERE false`), t).rejects.toThrow(DENEGADO);
  });
});
