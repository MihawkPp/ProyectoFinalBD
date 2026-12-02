// Errores de la aplicación en formato RFC 7807 (application/problem+json).

export interface ProblemFieldError {
  campo: string;
  mensaje: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: ProblemFieldError[];
  [ext: string]: unknown;
}

const TYPE_BASE = 'https://errores.plataforma.local/';

export class AppError extends Error {
  readonly status: number;
  readonly title: string;
  readonly type: string;
  readonly errors?: ProblemFieldError[];
  readonly extra?: Record<string, unknown>;

  constructor(
    status: number,
    title: string,
    detail?: string,
    opts: { type?: string; errors?: ProblemFieldError[]; extra?: Record<string, unknown> } = {},
  ) {
    super(detail ?? title);
    this.name = 'AppError';
    this.status = status;
    this.title = title;
    this.type = TYPE_BASE + (opts.type ?? slug(title));
    this.errors = opts.errors;
    this.extra = opts.extra;
  }

  toProblem(instance?: string): ProblemDetails {
    return {
      type: this.type,
      title: this.title,
      status: this.status,
      detail: this.message,
      ...(instance ? { instance } : {}),
      ...(this.errors?.length ? { errors: this.errors } : {}),
      ...(this.extra ?? {}),
    };
  }
}

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export const badRequest = (detail: string, errors?: ProblemFieldError[]) =>
  new AppError(400, 'Solicitud inválida', detail, { type: 'solicitud-invalida', errors });
export const unauthorized = (detail = 'Debe iniciar sesión.') =>
  new AppError(401, 'No autenticado', detail, { type: 'no-autenticado' });
export const forbidden = (detail = 'No tiene permiso para realizar esta acción.') =>
  new AppError(403, 'Acceso denegado', detail, { type: 'acceso-denegado' });
export const notFound = (detail = 'El recurso no existe.') =>
  new AppError(404, 'No encontrado', detail, { type: 'no-encontrado' });
export const conflict = (detail: string, extra?: Record<string, unknown>) =>
  new AppError(409, 'Conflicto', detail, { type: 'conflicto', extra });
export const unprocessable = (detail: string, errors?: ProblemFieldError[]) =>
  new AppError(422, 'Referencia o regla inválida', detail, { type: 'regla-invalida', errors });
export const tooManyRequests = (detail: string, retryAfterSeconds: number) =>
  new AppError(429, 'Demasiados intentos', detail, {
    type: 'demasiados-intentos',
    extra: { retryAfter: retryAfterSeconds },
  });
export const serviceUnavailable = (detail: string) =>
  new AppError(503, 'Servicio no disponible', detail, { type: 'servicio-no-disponible' });

/** Error de PostgreSQL tal como lo entrega node-postgres. */
export interface PgError {
  code?: string;
  constraint?: string;
  detail?: string;
  table?: string;
}

export function isPgError(e: unknown): e is PgError & Error {
  return (
    e instanceof Error &&
    typeof (e as PgError).code === 'string' &&
    /^[0-9A-Z]{5}$/.test((e as PgError).code!)
  );
}

/**
 * Traduce errores de restricción a problemas legibles, sin filtrar SQL al cliente.
 * Cada servicio puede pasar mensajes por nombre de restricción.
 */
export function translatePgError(e: PgError, messages: Record<string, string> = {}): AppError | null {
  const byName = e.constraint ? messages[e.constraint] : undefined;
  switch (e.code) {
    case '23505':
      return conflict(byName ?? 'Ya existe un registro con esos datos únicos.', {
        restriccion: e.constraint,
      });
    case '23503':
      return unprocessable(byName ?? 'Una referencia no existe.');
    case '23514':
      return e.constraint === 'ck_inv_existencia'
        ? conflict(byName ?? 'Stock insuficiente.', { restriccion: e.constraint })
        : unprocessable(byName ?? 'El dato no cumple una regla del dominio.');
    case '23502':
      return badRequest(byName ?? 'Falta un dato obligatorio.');
    case '22P02':
    case '22003':
      return badRequest('Formato de dato inválido.');
    case '57014':
      return new AppError(504, 'Tiempo de espera agotado', 'La consulta tardó demasiado.', {
        type: 'tiempo-agotado',
      });
    default:
      return null;
  }
}
