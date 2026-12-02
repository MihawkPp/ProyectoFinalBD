import { describe, expect, it } from 'vitest';
import { navPara, puedeVer } from '../src/lib/nav';
import { tonoDe } from '../src/lib/status';

const ids = (rol: Parameters<typeof navPara>[0]) => navPara(rol).map((n) => n.id);

describe('menú por rol (deriva de la matriz de permisos)', () => {
  it('ADMINISTRADOR ve todo', () =>
    expect(ids('ADMINISTRADOR')).toEqual([
      'dashboard',
      'catalogo',
      'inventario',
      'compras',
      'ventas',
      'reportes',
      'administracion',
      'perfil',
    ]));
  it('VENDEDOR: catálogo y ventas; sin inventario, compras, reportes ni administración', () =>
    expect(ids('VENDEDOR')).toEqual(['dashboard', 'catalogo', 'ventas', 'perfil']));
  it('INVENTARIO: catálogo e inventario', () =>
    expect(ids('INVENTARIO')).toEqual(['dashboard', 'catalogo', 'inventario', 'perfil']));
  it('COMPRAS: catálogo y compras', () =>
    expect(ids('COMPRAS')).toEqual(['dashboard', 'catalogo', 'compras', 'perfil']));
  it('AUDITOR y GERENCIA: lectura de todo, incluida auditoría', () => {
    expect(ids('AUDITOR')).toEqual(ids('ADMINISTRADOR'));
    expect(ids('GERENCIA')).toEqual(ids('ADMINISTRADOR'));
  });
  it('rutas protegidas', () => {
    expect(puedeVer('VENDEDOR', '/administracion/auditoria')).toBe(false);
    expect(puedeVer('VENDEDOR', '/ventas')).toBe(true);
    expect(puedeVer('COMPRAS', '/inventario/existencias')).toBe(false);
    expect(puedeVer('INVENTARIO', '/perfil')).toBe(true);
  });
});

it('mapa de color de estados único', () => {
  expect(tonoDe('ANULADO')).toBe('danger');
  expect(tonoDe('ENTREGADO')).toBe('success');
  expect(tonoDe('DESCONOCIDO')).toBe('neutral');
});
