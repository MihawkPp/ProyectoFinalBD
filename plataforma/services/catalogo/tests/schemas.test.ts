import { describe, expect, it } from 'vitest';
import { clienteUpdate, productoCreate, productoUpdate, sedeUpdate } from '../src/schemas';

describe('esquemas de catálogo', () => {
  it('un PATCH parcial no toca el estado (no reactiva registros INACTIVO)', () => {
    expect(productoUpdate.parse({ nombre: 'Nuevo nombre' })).toEqual({ nombre: 'Nuevo nombre' });
    expect(sedeUpdate.parse({ ciudad: 'Cali' })).not.toHaveProperty('estado');
    expect(clienteUpdate.safeParse({}).success).toBe(false);
  });

  it('al crear, estado vale ACTIVO y el SKU se normaliza en mayúsculas', () => {
    const p = productoCreate.parse({
      sku: 'abc-1',
      nombre: 'Producto',
      id_categoria: 1,
      unidad_medida: 'KG',
      precio_lista: '1500.5',
    });
    expect(p).toMatchObject({ sku: 'ABC-1', estado: 'ACTIVO', precio_lista: '1500.5' });
  });

  it.each(['0', '0.00', '-1', '1.234', '1e3', '1,5', '1234567890123'])(
    'precio inválido: %s',
    (precio_lista) => {
      expect(productoUpdate.safeParse({ precio_lista }).success).toBe(false);
    },
  );

  it('no permite cambiar el SKU', () => {
    expect(productoUpdate.parse({ sku: 'OTRO', nombre: 'x y z' })).not.toHaveProperty('sku');
  });
});
