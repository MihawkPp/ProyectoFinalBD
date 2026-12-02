// JWT de acceso (HS256) y utilidades de autorización compartidas.
// En producción real se usaría RS256 con JWKS publicado por identidad (ver docs/decisiones.md).
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from './errors';
import { MATRIZ, esRol, type Dominio, type Rol } from './permissions';

export interface AccessClaims {
  sub: string; // id_usuario
  rol: Rol;
  id_empleado: number;
  id_sede: number;
  nombre: string;
  usuario: string;
}

export interface AuthUser {
  idUsuario: number;
  rol: Rol;
  idEmpleado: number;
  idSede: number;
  nombre: string;
  usuario: string;
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
const ISSUER = 'empresa-identidad';
const AUDIENCE = 'empresa-plataforma';

function key(secret: string): Uint8Array {
  if (secret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(claims: AccessClaims, secret: string): Promise<string> {
  const { sub, ...rest } = claims;
  return new SignJWT({ ...rest })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(key(secret));
}

export async function verifyAccessToken(token: string, secret: string): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    const rol = payload.rol;
    if (
      !esRol(rol) ||
      typeof payload.sub !== 'string' ||
      typeof payload.id_empleado !== 'number' ||
      typeof payload.id_sede !== 'number'
    ) {
      throw unauthorized('Token con datos incompletos.');
    }
    return {
      idUsuario: Number(payload.sub),
      rol,
      idEmpleado: payload.id_empleado,
      idSede: payload.id_sede,
      nombre: String(payload.nombre ?? ''),
      usuario: String(payload.usuario ?? ''),
    };
  } catch (e) {
    if (e instanceof joseErrors.JWTExpired) throw unauthorized('La sesión expiró.');
    if (e instanceof Error && e.name === 'AppError') throw e;
    throw unauthorized('Token inválido.');
  }
}

export function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

/** Hook onRequest (antes de validar el cuerpo): exige JWT válido y, opcionalmente, uno de los roles indicados. */
export function requireAuth(secret: string, roles?: readonly Rol[]) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const token = bearer(req);
    if (!token) throw unauthorized();
    req.user = await verifyAccessToken(token, secret);
    if (roles && !roles.includes(req.user.rol)) throw forbidden();
  };
}

/** Hook onRequest para rutas /internal/*: solo con x-service-token. */
export function requireServiceToken(expected: string) {
  const exp = Buffer.from(expected);
  return async (req: FastifyRequest) => {
    const got = req.headers['x-service-token'];
    const buf = Buffer.from(typeof got === 'string' ? got : '');
    if (buf.length !== exp.length || !timingSafeEqual(buf, exp)) throw forbidden('Ruta interna.');
  };
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Sede a la que queda limitado el usuario en un dominio (null = toda la empresa).
 * Sale de la matriz compartida: INVENTARIO en inventarios y VENDEDOR en ventas operan solo su sede.
 */
export function sedeDeAlcance(user: Pick<AuthUser, 'rol' | 'idSede'>, dominio: Dominio): number | null {
  return MATRIZ[dominio][user.rol].alcance === 'sede' ? user.idSede : null;
}
