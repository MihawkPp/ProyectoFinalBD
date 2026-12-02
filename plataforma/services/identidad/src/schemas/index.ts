import { z } from 'zod';
import { ROLES, paginationQuery } from '@empresa/shared';
import { ACCIONES_AUDITORIA } from '../repositories/auditoria.repo';

const estado = z.enum(['ACTIVO', 'INACTIVO']);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato YYYY-MM-DD');
const idParam = z.object({ id: z.coerce.number().int().positive() });

export const loginBody = z.object({
  usuario: z.string().trim().min(1, 'obligatorio').max(50),
  password: z.string().min(1, 'obligatorio').max(72),
});

export const changePasswordBody = z.object({
  actual: z.string().min(1).max(72),
  nueva: z.string().min(1).max(72),
});

export const publicUser = z.object({
  id_usuario: z.number(),
  id_empleado: z.number(),
  nombre_usuario: z.string(),
  nombre: z.string(),
  rol: z.enum(ROLES),
  id_sede: z.number(),
});

export const sessionResponse = z.object({
  accessToken: z.string(),
  expiresIn: z.number(),
  usuario: publicUser,
});

export const meResponse = publicUser.extend({ cargo: z.string(), correo: z.string() });

export const auditoriaQuery = paginationQuery.extend({
  id_usuario: z.coerce.number().int().positive().optional(),
  usuario: z.string().trim().max(50).optional(),
  accion: z.enum(ACCIONES_AUDITORIA).optional(),
  objeto: z.string().trim().max(100).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
});

export const auditoriaInternalBody = z.object({
  id_usuario: z.number().int().positive(),
  accion: z.enum(ACCIONES_AUDITORIA),
  objeto: z.string().trim().min(1).max(500),
});

export const empleadosQuery = paginationQuery.extend({
  id_sede: z.coerce.number().int().positive().optional(),
  estado: estado.optional(),
  cargo: z.string().max(50).optional(),
});

const empleadoBase = z.object({
  id_sede: z.number().int().positive(),
  num_documento: z.string().trim().min(3).max(20),
  nombre_completo: z.string().trim().min(3).max(150),
  cargo: z.string().trim().min(2).max(50),
  correo: z.string().trim().toLowerCase().email().max(120),
  estado,
});

export const empleadoCreate = empleadoBase.extend({ estado: estado.default('ACTIVO') });

// Parte del esquema base (sin default): un PATCH parcial no debe reactivar a un empleado INACTIVO.
export const empleadoUpdate = empleadoBase
  .omit({ num_documento: true })
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Sin cambios');

export const usuariosQuery = paginationQuery.extend({
  rol: z.enum(ROLES).optional(),
  estado: estado.optional(),
  id_sede: z.coerce.number().int().positive().optional(),
});

export const usuarioCreate = z.object({
  id_empleado: z.number().int().positive(),
  nombre_usuario: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-z0-9_.-]+$/, 'solo minúsculas, números, punto, guion y guion bajo'),
  password: z.string().min(1).max(72),
  rol: z.enum(ROLES),
});

export const usuarioUpdate = z
  .object({ rol: z.enum(ROLES).optional(), estado: estado.optional() })
  .refine((v) => v.rol !== undefined || v.estado !== undefined, 'Sin cambios');

export const resetPasswordBody = z.object({ password: z.string().min(1).max(72) });

export { idParam };

export const empleadosLookupBody = z.object({
  ids: z.array(z.coerce.number().int().positive().max(2_147_483_647)).min(1).max(500),
});
