// Reglas de autenticación: login con pgcrypto, JWT de acceso, refresh tokens rotativos con detección de reuso.
import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import {
  AppError,
  REFRESH_TOKEN_TTL_SECONDS,
  randomToken,
  sha256Hex,
  signAccessToken,
  unauthorized,
  withTransaction,
  type DbPool,
} from '@empresa/shared';
import type { UsuariosRepository, UsuarioRow } from '../repositories/usuarios.repo';
import type { TokensRepository } from '../repositories/tokens.repo';
import type { AuditoriaRepository } from '../repositories/auditoria.repo';
import { validarPolitica } from './password-policy';

const CREDENCIALES_INVALIDAS = 'Usuario o contraseña incorrectos.';

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpira: Date;
  usuario: PublicUser;
}

export interface PublicUser {
  id_usuario: number;
  id_empleado: number;
  nombre_usuario: string;
  nombre: string;
  rol: UsuarioRow['rol'];
  id_sede: number;
}

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

/** Formato del refresh token opaco: `<jti>.<secreto>`; en la base solo se guarda sha256(token). */
function newRefreshToken() {
  const jti = randomUUID();
  const token = `${jti}.${randomToken(32)}`;
  return { jti, token, hash: sha256Hex(token) };
}

export class AuthService {
  constructor(
    private readonly pool: DbPool,
    private readonly usuarios: UsuariosRepository,
    private readonly tokens: TokensRepository,
    private readonly auditoria: AuditoriaRepository,
    private readonly jwtSecret: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  async login(nombreUsuario: string, password: string, client: ClientInfo): Promise<SessionTokens> {
    const row = await this.usuarios.findForLogin(nombreUsuario, password);
    if (!row) {
      // Usuario inexistente: mismo costo de cálculo y solo log (auditoria_accesos exige id_usuario).
      await this.usuarios.dummyCrypt(password);
      this.log.warn(
        { evento: 'login_fallido', motivo: 'usuario_inexistente', ip: client.ip },
        'intento de login fallido',
      );
      throw unauthorized(CREDENCIALES_INVALIDAS);
    }
    if (!row.password_ok) {
      await this.auditoria.insert(row.id_usuario, 'LOGIN', 'auth/login:FALLIDO');
      this.log.warn(
        { evento: 'login_fallido', id_usuario: row.id_usuario, ip: client.ip },
        'intento de login fallido',
      );
      throw unauthorized(CREDENCIALES_INVALIDAS);
    }
    if (row.estado !== 'ACTIVO' || row.estado_empleado !== 'ACTIVO') {
      await this.auditoria.insert(row.id_usuario, 'LOGIN', 'auth/login:FALLIDO:INACTIVO');
      throw new AppError(
        401,
        'Cuenta inactiva',
        'El usuario o el empleado está inactivo. Contacte al administrador.',
        {
          type: 'cuenta-inactiva',
        },
      );
    }

    const usuario: PublicUser = {
      id_usuario: row.id_usuario,
      id_empleado: row.id_empleado,
      nombre_usuario: row.nombre_usuario,
      nombre: row.nombre_completo,
      rol: row.rol,
      id_sede: row.id_sede,
    };
    const familia = randomUUID();
    const rt = newRefreshToken();
    const expira = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    await withTransaction(this.pool, async (tx) => {
      await this.tokens.insert(
        {
          jti: rt.jti,
          id_usuario: row.id_usuario,
          familia,
          token_hash: rt.hash,
          expira,
          ip: client.ip,
          user_agent: client.userAgent,
        },
        tx,
      );
      await this.auditoria.insert(row.id_usuario, 'LOGIN', 'auth/login', tx);
    });
    return { accessToken: await this.sign(usuario), refreshToken: rt.token, refreshExpira: expira, usuario };
  }

  async refresh(token: string, client: ClientInfo): Promise<SessionTokens> {
    if (!/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(token)) throw unauthorized('Sesión no válida.');
    const hash = sha256Hex(token);
    const result = await withTransaction(this.pool, async (tx) => {
      const current = await this.tokens.findByHashForUpdate(hash, tx);
      if (!current) return { error: 'Sesión no válida.' } as const;
      if (current.revocado) {
        if (current.motivo_revocado === 'ROTADO') {
          // Reuso de un token ya rotado: posible robo. Se invalida toda la familia.
          await this.tokens.revokeFamily(current.familia, 'REUSO', tx);
          this.log.warn(
            { evento: 'refresh_reuso', id_usuario: current.id_usuario },
            'reuso de refresh token; familia revocada',
          );
        }
        return { error: 'La sesión fue cerrada. Inicie sesión de nuevo.' } as const;
      }
      if (new Date(current.expira).getTime() <= Date.now()) return { error: 'La sesión expiró.' } as const;

      const u = await this.usuarios.findById(current.id_usuario, tx);
      if (!u || u.estado !== 'ACTIVO' || u.estado_empleado !== 'ACTIVO') {
        await this.tokens.revokeFamily(current.familia, 'INACTIVO', tx);
        return { error: 'La cuenta está inactiva.' } as const;
      }
      const next = newRefreshToken();
      const expira = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
      await this.tokens.insert(
        {
          jti: next.jti,
          id_usuario: u.id_usuario,
          familia: current.familia,
          token_hash: next.hash,
          expira,
          ip: client.ip,
          user_agent: client.userAgent,
        },
        tx,
      );
      await this.tokens.revoke(current.jti, 'ROTADO', tx, next.jti);
      return { usuario: toPublic(u), token: next.token, expira } as const;
    });
    // La revocación por reuso debe quedar confirmada antes de responder 401.
    if ('error' in result) throw unauthorized(result.error);
    return {
      accessToken: await this.sign(result.usuario),
      refreshToken: result.token,
      refreshExpira: result.expira,
      usuario: result.usuario,
    };
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.tokens.revokeByHash(sha256Hex(token), 'LOGOUT');
  }

  async me(idUsuario: number): Promise<PublicUser & { cargo: string; correo: string }> {
    const u = await this.usuarios.findById(idUsuario);
    if (!u || u.estado !== 'ACTIVO' || u.estado_empleado !== 'ACTIVO')
      throw unauthorized('La cuenta ya no está activa.');
    return { ...toPublic(u), cargo: u.cargo, correo: u.correo };
  }

  /** Cambio de contraseña propio: exige la actual y cierra las demás sesiones (no la actual). */
  async changeOwnPassword(
    idUsuario: number,
    actual: string,
    nueva: string,
    currentRefresh?: string,
  ): Promise<void> {
    const u = await this.usuarios.findById(idUsuario);
    if (!u) throw unauthorized();
    validarPolitica(nueva, u.nombre_usuario);
    const familia = currentRefresh ? await this.tokens.familiaOf(sha256Hex(currentRefresh)) : null;
    await withTransaction(this.pool, async (tx) => {
      if (!(await this.usuarios.checkPassword(idUsuario, actual, tx))) {
        throw new AppError(422, 'Contraseña actual incorrecta', 'La contraseña actual no coincide.', {
          type: 'contrasena-incorrecta',
          errors: [{ campo: 'actual', mensaje: 'No coincide' }],
        });
      }
      if (await this.usuarios.checkPassword(idUsuario, nueva, tx)) {
        throw new AppError(
          422,
          'Contraseña repetida',
          'La nueva contraseña debe ser distinta de la actual.',
          {
            type: 'contrasena-repetida',
            errors: [{ campo: 'nueva', mensaje: 'Debe ser distinta de la actual' }],
          },
        );
      }
      await this.usuarios.setPassword(idUsuario, nueva, tx);
      await this.tokens.revokeAllForUser(idUsuario, 'ADMIN', tx, familia ?? undefined);
      await this.auditoria.insert(idUsuario, 'UPDATE', 'identidad.usuarios:contrasena', tx);
    });
  }

  private sign(u: PublicUser): Promise<string> {
    return signAccessToken(
      {
        sub: String(u.id_usuario),
        rol: u.rol,
        id_empleado: u.id_empleado,
        id_sede: u.id_sede,
        nombre: u.nombre,
        usuario: u.nombre_usuario,
      },
      this.jwtSecret,
    );
  }
}

export function toPublic(u: UsuarioRow): PublicUser {
  return {
    id_usuario: u.id_usuario,
    id_empleado: u.id_empleado,
    nombre_usuario: u.nombre_usuario,
    nombre: u.nombre_completo,
    rol: u.rol,
    id_sede: u.id_sede,
  };
}
