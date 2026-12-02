// Administración de empleados y usuarios (solo ADMINISTRADOR). Sin borrados: se usa estado INACTIVO.
import {
  conflict,
  notFound,
  pageOf,
  unprocessable,
  withTransaction,
  type DbPool,
  type Rol,
} from '@empresa/shared';
import type { EmpleadosRepository, EmpleadoRow } from '../repositories/empleados.repo';
import type { UsuariosRepository } from '../repositories/usuarios.repo';
import type { TokensRepository } from '../repositories/tokens.repo';
import type { AuditoriaRepository } from '../repositories/auditoria.repo';
import { validarPolitica } from './password-policy';
import { toPublic } from './auth.service';

/** Verifica que una sede exista en catalogo (aislamiento: se consulta por HTTP, no por SQL). */
export interface SedesLookup {
  existeSede(idSede: number, requestId?: string): Promise<boolean>;
}

export class AdminService {
  constructor(
    private readonly pool: DbPool,
    private readonly empleados: EmpleadosRepository,
    private readonly usuarios: UsuariosRepository,
    private readonly tokens: TokensRepository,
    private readonly auditoria: AuditoriaRepository,
    private readonly sedes: SedesLookup,
  ) {}

  // ---------- empleados ----------
  async listEmpleados(f: Parameters<EmpleadosRepository['list']>[0]) {
    const { rows, total } = await this.empleados.list(f);
    return pageOf(rows, total, f);
  }

  async getEmpleado(id: number): Promise<EmpleadoRow> {
    const e = await this.empleados.findById(id);
    if (!e) throw notFound('El empleado no existe.');
    return e;
  }

  async createEmpleado(
    d: Omit<EmpleadoRow, 'id_empleado' | 'id_usuario' | 'nombre_usuario' | 'rol'>,
    actor: number,
    requestId?: string,
  ) {
    await this.assertSede(d.id_sede, requestId);
    const id = await this.empleados.create(d);
    await this.auditoria.insert(actor, 'INSERT', `identidad.empleados:${id}`);
    return this.getEmpleado(id);
  }

  async updateEmpleado(
    id: number,
    d: Partial<Pick<EmpleadoRow, 'id_sede' | 'nombre_completo' | 'cargo' | 'correo' | 'estado'>>,
    actor: { idUsuario: number; idEmpleado: number },
    requestId?: string,
  ) {
    const actual = await this.getEmpleado(id);
    if (d.id_sede !== undefined && d.id_sede !== actual.id_sede) await this.assertSede(d.id_sede, requestId);
    if (d.estado === 'INACTIVO' && id === actor.idEmpleado)
      throw conflict('No puede inactivar su propio empleado.');
    await this.empleados.update(id, d);
    if (d.estado === 'INACTIVO' && actual.id_usuario)
      await this.tokens.revokeAllForUser(actual.id_usuario, 'INACTIVO');
    await this.auditoria.insert(actor.idUsuario, 'UPDATE', `identidad.empleados:${id}`);
    return this.getEmpleado(id);
  }

  // ---------- usuarios ----------
  async listUsuarios(f: Parameters<UsuariosRepository['list']>[0]) {
    const { rows, total } = await this.usuarios.list(f);
    return pageOf(rows.map(sinHash), total, f);
  }

  async getUsuario(id: number) {
    const u = await this.usuarios.findById(id);
    if (!u) throw notFound('El usuario no existe.');
    return sinHash(u);
  }

  async createUsuario(
    d: { id_empleado: number; nombre_usuario: string; password: string; rol: Rol },
    actor: number,
  ) {
    const emp = await this.empleados.findById(d.id_empleado);
    if (!emp) throw unprocessable('El empleado no existe.', [{ campo: 'id_empleado', mensaje: 'No existe' }]);
    if (emp.estado !== 'ACTIVO')
      throw unprocessable('El empleado está inactivo.', [{ campo: 'id_empleado', mensaje: 'Inactivo' }]);
    if (emp.id_usuario) throw conflict('Ese empleado ya tiene usuario.');
    validarPolitica(d.password, d.nombre_usuario);
    const id = await withTransaction(this.pool, async (tx) => {
      const nuevo = await this.usuarios.create(d, tx);
      await this.auditoria.insert(actor, 'INSERT', `identidad.usuarios:${nuevo}`, tx);
      return nuevo;
    });
    return this.getUsuario(id);
  }

  async updateUsuario(id: number, d: { rol?: Rol; estado?: 'ACTIVO' | 'INACTIVO' }, actor: number) {
    await this.getUsuario(id);
    if (id === actor && (d.estado === 'INACTIVO' || (d.rol && d.rol !== 'ADMINISTRADOR'))) {
      throw conflict('No puede inactivar su propio usuario ni quitarse el rol de administrador.');
    }
    await withTransaction(this.pool, async (tx) => {
      await this.usuarios.update(id, d, tx);
      // Cambiar rol o inactivar invalida las sesiones: el nuevo rol entra en el siguiente login.
      if (d.estado === 'INACTIVO' || d.rol)
        await this.tokens.revokeAllForUser(id, d.estado === 'INACTIVO' ? 'INACTIVO' : 'ADMIN', tx);
      await this.auditoria.insert(actor, 'UPDATE', `identidad.usuarios:${id}`, tx);
    });
    return this.getUsuario(id);
  }

  async resetPassword(id: number, password: string, actor: number) {
    const u = await this.getUsuario(id);
    validarPolitica(password, u.nombre_usuario);
    await withTransaction(this.pool, async (tx) => {
      await this.usuarios.setPassword(id, password, tx);
      await this.tokens.revokeAllForUser(id, 'ADMIN', tx);
      await this.auditoria.insert(actor, 'UPDATE', `identidad.usuarios:${id}:contrasena`, tx);
    });
  }

  private async assertSede(idSede: number, requestId?: string) {
    if (!(await this.sedes.existeSede(idSede, requestId))) {
      throw unprocessable(`La sede ${idSede} no existe en catálogo.`, [
        { campo: 'id_sede', mensaje: 'No existe' },
      ]);
    }
  }
}

/** Respuesta pública de usuario: nunca incluye password_hash (la consulta tampoco lo selecciona). */
function sinHash<T extends Parameters<typeof toPublic>[0]>(u: T) {
  return {
    ...toPublic(u),
    estado: u.estado,
    fecha_creacion: u.fecha_creacion,
    cargo: u.cargo,
    correo: u.correo,
    estado_empleado: u.estado_empleado,
  };
}
