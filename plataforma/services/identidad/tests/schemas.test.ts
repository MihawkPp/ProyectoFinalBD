import { describe, expect, it } from 'vitest';
import { empleadoCreate, empleadoUpdate } from '../src/schemas';

describe('esquemas de empleados', () => {
  it('un PATCH parcial no reactiva a un empleado INACTIVO', () => {
    expect(empleadoUpdate.parse({ cargo: 'Vendedor' })).toEqual({ cargo: 'Vendedor' });
    expect(empleadoUpdate.safeParse({}).success).toBe(false);
  });
  it('al crear, estado vale ACTIVO', () => {
    const e = empleadoCreate.parse({
      id_sede: 1,
      num_documento: '123456',
      nombre_completo: 'Ana Pérez',
      cargo: 'Vendedor',
      correo: 'ANA@empresa.com',
    });
    expect(e).toMatchObject({ estado: 'ACTIVO', correo: 'ana@empresa.com' });
  });
});
