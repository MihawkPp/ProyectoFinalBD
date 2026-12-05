import type { Rol } from '@empresa/shared/permissions';

// Cliente HTTP de la web.
// - El access token vive solo en memoria (nunca en localStorage).
// - Ante 401 intenta una renovación silenciosa (una sola a la vez) y repite la petición.
// - Si una petición tarda > 3 s, avisa "Conectando con la base de datos…" (Neon puede estar despertando).

export interface Problem {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: { campo: string; mensaje: string }[];
  retryAfter?: number;
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }
  get status() {
    return this.problem.status;
  }
}

export interface SessionPayload {
  accessToken: string;
  expiresIn: number;
  usuario: {
    id_usuario: number;
    id_empleado: number;
    nombre_usuario: string;
    nombre: string;
    rol: Rol;
    id_sede: number;
  };
}

const BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';
const SLOW_MS = 3_000;
/** Pista (no secreta) de que hubo sesión: evita pedir /refresh a visitantes que nunca iniciaron sesión. */
const HINT = 'sesion-activa';
export const sessionHint = {
  get: () => localStorage.getItem(HINT) === '1',
  set: (on: boolean) => (on ? localStorage.setItem(HINT, '1') : localStorage.removeItem(HINT)),
};

let accessToken: string | null = null;
let refreshing: Promise<SessionPayload | null> | null = null;
let pending = 0;
let slowTimer: ReturnType<typeof setTimeout> | null = null;

type Listener = (v: boolean) => void;
const slowListeners = new Set<Listener>();
const sessionListeners = new Set<(s: SessionPayload | null) => void>();

export function onSlow(l: Listener) {
  slowListeners.add(l);
  return () => void slowListeners.delete(l);
}
export function onSession(l: (s: SessionPayload | null) => void) {
  sessionListeners.add(l);
  return () => void sessionListeners.delete(l);
}

function begin() {
  pending++;
  if (!slowTimer) slowTimer = setTimeout(() => slowListeners.forEach((l) => l(true)), SLOW_MS);
}
function end() {
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = null;
    slowListeners.forEach((l) => l(false));
  }
}

export function setAccessToken(t: string | null) {
  accessToken = t;
}

async function parse(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return { title: 'Respuesta inválida', status: res.status };
  }
}

function toProblem(res: Response, body: unknown): Problem {
  const p = (body ?? {}) as Partial<Problem>;
  const retry = Number(res.headers.get('retry-after'));
  return {
    title: p.title ?? 'Error',
    status: p.status ?? res.status,
    detail: p.detail ?? (res.status >= 500 ? 'El servicio no está disponible. Intente de nuevo.' : undefined),
    type: p.type,
    errors: p.errors,
    instance: p.instance,
    retryAfter: Number.isFinite(retry) && retry > 0 ? retry : p.retryAfter,
  };
}

/** Renovación silenciosa con el refresh token (cookie httpOnly). Una sola en vuelo. */
export function refreshSession(): Promise<SessionPayload | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
        if (!res.ok) {
          accessToken = null;
          sessionHint.set(false);
          sessionListeners.forEach((l) => l(null));
          return null;
        }
        const s = (await res.json()) as SessionPayload;
        accessToken = s.accessToken;
        sessionHint.set(true);
        sessionListeners.forEach((l) => l(s));
        return s;
      } catch {
        return null;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  signal?: AbortSignal;
  idempotencyKey?: string;
  /** Para login/refresh/logout: no intentar renovar ante 401. */
  skipRefresh?: boolean;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const doFetch = () =>
    fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      signal: opts.signal,
      headers: {
        accept: 'application/json',
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...(opts.idempotencyKey ? { 'idempotency-key': opts.idempotencyKey } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  begin();
  try {
    let res = await doFetch();
    if (res.status === 401 && !opts.skipRefresh) {
      const s = await refreshSession();
      if (s) res = await doFetch();
    }
    const body = await parse(res);
    if (!res.ok) throw new ApiError(toProblem(res, body));
    return body as T;
  } catch (e) {
    if (e instanceof ApiError || (e instanceof DOMException && e.name === 'AbortError')) throw e;
    throw new ApiError({
      title: 'Sin conexión',
      status: 0,
      detail: 'No se pudo contactar al servidor. Revise su conexión.',
    });
  } finally {
    end();
  }
}

/** Descarga un archivo (p. ej. CSV de reportes) con el token en memoria; nunca pone el token en la URL. */
export async function descargar(path: string, nombre: string): Promise<void> {
  const doFetch = () =>
    fetch(`${BASE}${path}`, {
      credentials: 'include',
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
    });
  begin();
  try {
    let res = await doFetch();
    if (res.status === 401 && (await refreshSession())) res = await doFetch();
    if (!res.ok) throw new ApiError(toProblem(res, await parse(res)));
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } finally {
    end();
  }
}

// ---------- streaming (Server-Sent Events sobre POST) ----------

export interface EventoStream {
  tipo: string;
  datos: Record<string, unknown>;
}

/** Lector incremental de text/event-stream: acepta fragmentos de cualquier tamaño (un evento puede llegar partido). */
export function crearLectorSSE(onEvento: (e: EventoStream) => void) {
  let buffer = '';
  const procesar = (bloque: string) => {
    let tipo = 'message';
    const datos: string[] = [];
    for (const linea of bloque.split('\n')) {
      if (!linea || linea.startsWith(':')) continue; // comentario o latido
      const i = linea.indexOf(':');
      const campo = i === -1 ? linea : linea.slice(0, i);
      const valor = i === -1 ? '' : linea.slice(i + 1).replace(/^ /, '');
      if (campo === 'event') tipo = valor;
      else if (campo === 'data') datos.push(valor);
    }
    if (!datos.length) return;
    try {
      const v: unknown = JSON.parse(datos.join('\n'));
      onEvento({ tipo, datos: v && typeof v === 'object' ? (v as Record<string, unknown>) : {} });
    } catch {
      /* evento mal formado: se ignora */
    }
  };
  return {
    push(fragmento: string) {
      buffer += fragmento.replace(/\r\n?/g, '\n');
      let fin: number;
      while ((fin = buffer.indexOf('\n\n')) !== -1) {
        procesar(buffer.slice(0, fin));
        buffer = buffer.slice(fin + 2);
      }
    },
    end() {
      if (buffer.trim()) procesar(buffer);
      buffer = '';
    },
  };
}

/**
 * POST con respuesta en streaming (SSE). Reutiliza la sesión de `api`: token en memoria, cookie de refresh y una
 * renovación con un reintento ante 401. No activa el aviso "Conectando…" (una respuesta larga no es lentitud).
 * Errores HTTP → ApiError (con retryAfter en 429); cancelación → AbortError.
 */
export async function apiStream(
  path: string,
  body: unknown,
  opts: { signal?: AbortSignal; onEvento: (e: EventoStream) => void },
): Promise<void> {
  const doFetch = () =>
    fetch(`${BASE}${path}`, {
      method: 'POST',
      credentials: 'include',
      signal: opts.signal,
      headers: {
        accept: 'text/event-stream',
        'content-type': 'application/json',
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });

  let res: Response;
  try {
    res = await doFetch();
    if (res.status === 401) {
      const s = await refreshSession();
      if (s) res = await doFetch();
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError({
      title: 'Sin conexión',
      status: 0,
      detail: 'No se pudo contactar al servidor. Revise su conexión.',
    });
  }
  if (!res.ok) throw new ApiError(toProblem(res, await parse(res)));
  if (!res.body) throw new ApiError({ title: 'Respuesta inválida', status: res.status });

  const lector = crearLectorSSE(opts.onEvento);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      lector.push(value);
    }
    lector.end();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    if (opts.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
    throw new ApiError({
      title: 'Conexión interrumpida',
      status: 0,
      detail: 'Se perdió la conexión mientras llegaba la respuesta.',
    });
  } finally {
    reader.releaseLock();
  }
}
