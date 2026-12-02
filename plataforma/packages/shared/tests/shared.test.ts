import { describe, expect, it } from 'vitest';
import {
  AppError,
  orderBy,
  likePattern,
  Where,
  translatePgError,
  signAccessToken,
  verifyAccessToken,
  todayBogota,
  formatCOP,
  formatDate,
  formatDateTime,
  puede,
  rolesCon,
  scrubSecrets,
  errorToProblem,
} from '../src/index';

const SECRET = 'x'.repeat(40);

describe('orderBy (lista blanca)', () => {
  const spec = {
    columns: { fecha: 'a.fecha_hora', accion: 'a.accion' },
    default: '-fecha',
    tieBreaker: 'a.id DESC',
  };
  it('usa el orden por defecto', () =>
    expect(orderBy(undefined, spec)).toBe('ORDER BY a.fecha_hora DESC, a.id DESC'));
  it('acepta varias columnas permitidas', () =>
    expect(orderBy('accion,-fecha', spec)).toBe('ORDER BY a.accion ASC, a.fecha_hora DESC, a.id DESC'));
  it('rechaza columnas no permitidas e intentos de inyección', () => {
    expect(() => orderBy('password_hash', spec)).toThrow(AppError);
    expect(() => orderBy('fecha; DROP TABLE x', spec)).toThrow(AppError);
    expect(() => orderBy('constructor', spec)).toThrow(AppError);
  });
});

describe('Where y LIKE', () => {
  it('numera los parámetros y escapa comodines', () => {
    const w = new Where()
      .addIf('LOGIN', (n) => `accion = $${n}`)
      .addIf(undefined, (n) => `x = $${n}`)
      .add((n) => `o ILIKE $${n}`, likePattern('50%_a'));
    expect(w.sql).toBe('WHERE accion = $1 AND o ILIKE $2');
    expect(w.values).toEqual(['LOGIN', '%50\\%\\_a%']);
    expect(w.limitOffset({ page: 3, pageSize: 10 })).toEqual({
      sql: 'LIMIT $3 OFFSET $4',
      values: ['LOGIN', '%50\\%\\_a%', 10, 20],
    });
  });
});

describe('errores de PostgreSQL', () => {
  it('UNIQUE → 409, FK → 422, stock negativo → 409', () => {
    expect(translatePgError({ code: '23505', constraint: 'uq_productos_sku' })?.status).toBe(409);
    expect(translatePgError({ code: '23503' })?.status).toBe(422);
    expect(translatePgError({ code: '23514', constraint: 'ck_inv_existencia' })?.status).toBe(409);
    expect(translatePgError({ code: '23514', constraint: 'ck_pedidos_estado' })?.status).toBe(422);
  });
  it('un error desconocido no filtra detalles', () => {
    const p = errorToProblem(new Error('select * from usuarios where password_hash = ...'));
    expect(p.status).toBe(500);
    expect(JSON.stringify(p)).not.toContain('password_hash');
  });
});

describe('JWT', () => {
  it('firma y verifica las claims', async () => {
    const t = await signAccessToken(
      { sub: '4', rol: 'VENDEDOR', id_empleado: 4, id_sede: 1, nombre: 'Empleado 4', usuario: 'user_4' },
      SECRET,
    );
    const u = await verifyAccessToken(t, SECRET);
    expect(u).toMatchObject({ idUsuario: 4, rol: 'VENDEDOR', idSede: 1, idEmpleado: 4 });
  });
  it('rechaza firma con otro secreto', async () => {
    const t = await signAccessToken(
      { sub: '1', rol: 'ADMINISTRADOR', id_empleado: 1, id_sede: 1, nombre: 'a', usuario: 'user_1' },
      SECRET,
    );
    await expect(verifyAccessToken(t, 'y'.repeat(40))).rejects.toMatchObject({ status: 401 });
  });
  it('rechaza alg none', async () => {
    const h = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const p = Buffer.from(
      JSON.stringify({ sub: '1', rol: 'ADMINISTRADOR', id_empleado: 1, id_sede: 1 }),
    ).toString('base64url');
    await expect(verifyAccessToken(`${h}.${p}.`, SECRET)).rejects.toMatchObject({ status: 401 });
  });
});

describe('fechas y formato es-CO', () => {
  it('la fecha de negocio es la de Bogotá, no UTC', () => {
    expect(todayBogota(new Date('2026-11-26T03:00:00Z'))).toBe('2026-11-25');
  });
  it('formatea COP sin decimales y fechas dd/MM/yyyy', () => {
    expect(formatCOP('153830700.00').replace(/\s/g, ' ')).toMatch(/153\.830\.700/);
    expect(formatDate('2026-10-31')).toBe('31/10/2026');
    expect(formatDateTime('2026-10-31T18:00:00.000Z')).toBe('31/10/2026 13:00');
  });
});

describe('matriz de permisos', () => {
  it('refleja la tabla del enunciado', () => {
    expect(puede('VENDEDOR', 'ventas', 'escribir')).toBe(true);
    expect(puede('AUDITOR', 'ventas', 'escribir')).toBe(false);
    expect(puede('COMPRAS', 'inventarios', 'leer')).toBe(false);
    expect(rolesCon('reportes', 'leer')).toEqual(['ADMINISTRADOR', 'GERENCIA', 'AUDITOR']);
    expect(rolesCon('identidad', 'escribir')).toEqual(['ADMINISTRADOR']);
  });
});

it('scrubSecrets oculta cadenas de conexión', () => {
  expect(scrubSecrets('fallo postgresql://svc:abc@ep-x.neon.tech/neondb')).toBe('fallo postgresql://***');
});

describe('sedeDeAlcance', () => {
  it('limita INVENTARIO y VENDEDOR a su sede solo en su dominio', async () => {
    const { sedeDeAlcance } = await import('../src/auth');
    expect(sedeDeAlcance({ rol: 'INVENTARIO', idSede: 2 }, 'inventarios')).toBe(2);
    expect(sedeDeAlcance({ rol: 'VENDEDOR', idSede: 1 }, 'ventas')).toBe(1);
    expect(sedeDeAlcance({ rol: 'VENDEDOR', idSede: 1 }, 'catalogo')).toBeNull();
    expect(sedeDeAlcance({ rol: 'ADMINISTRADOR', idSede: 1 }, 'inventarios')).toBeNull();
    expect(sedeDeAlcance({ rol: 'GERENCIA', idSede: 1 }, 'ventas')).toBeNull();
  });
});
