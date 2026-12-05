// Cliente HTTP hacia las rutas públicas /v1 de los servicios, SIEMPRE con el JWT del usuario que pregunta:
// así cada servicio aplica su propia matriz de roles y su filtro de sede. Nunca usa x-service-token ni /internal
// (a propósito no reutiliza InternalClient de @empresa/shared, que siempre envía x-service-token).
import { cabecerasCloudRun } from '@empresa/shared';
import type { Config, Servicio } from '../config';

export interface LlamadaServicio {
  /** JWT del usuario (sin el prefijo Bearer). */
  token: string;
  requestId: string;
  signal: AbortSignal;
  timeoutMs: number;
}

/** status 0 = sin respuesta (red caída, timeout o cancelación). */
export type RespuestaServicio =
  | { ok: true; status: number; body: unknown }
  | { ok: false; status: number; motivo?: 'timeout' | 'cancelado' | 'red' };

export interface ServiciosPort {
  get(servicio: Servicio, path: string, ctx: LlamadaServicio): Promise<RespuestaServicio>;
}

/** Solo rutas públicas de lectura: /v1/… sin `internal` ni secuencias de salto. */
export function rutaPermitida(path: string): boolean {
  return (
    /^\/v1\/[A-Za-z0-9/_-]*(\?[A-Za-z0-9_=&%.,:+-]*)?$/.test(path) &&
    !/internal/i.test(path) &&
    !path.includes('..')
  );
}

export class ServiciosHttp implements ServiciosPort {
  constructor(
    private readonly upstreams: Config['upstreams'],
    private readonly f: typeof fetch = fetch,
  ) {}

  async get(servicio: Servicio, path: string, ctx: LlamadaServicio): Promise<RespuestaServicio> {
    if (!rutaPermitida(path)) throw new Error('Ruta no permitida para el asistente.');
    const base = this.upstreams[servicio].replace(/\/$/, '');
    const tiempo = AbortSignal.timeout(ctx.timeoutMs);
    try {
      const res = await this.f(base + path, {
        method: 'GET',
        headers: {
          ...(await cabecerasCloudRun(base)),
          accept: 'application/json',
          authorization: `Bearer ${ctx.token}`,
          'x-request-id': ctx.requestId,
        },
        signal: AbortSignal.any([ctx.signal, tiempo]),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status, body: (await res.json()) as unknown };
    } catch {
      if (ctx.signal.aborted) return { ok: false, status: 0, motivo: 'cancelado' };
      if (tiempo.aborted) return { ok: false, status: 0, motivo: 'timeout' };
      return { ok: false, status: 0, motivo: 'red' };
    }
  }
}
