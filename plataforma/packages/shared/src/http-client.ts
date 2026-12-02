// Cliente HTTP interno entre servicios: timeout, x-service-token y x-request-id propagado.
// En Cloud Run agrega además el token de identidad de Google del servicio destino (ver cloud-run.ts).
import { AppError, serviceUnavailable } from './errors';
import { cabecerasCloudRun } from './cloud-run';

export interface InternalClientOptions {
  baseUrl: string;
  serviceToken: string;
  timeoutMs?: number;
  service: string;
}

export interface CallContext {
  requestId?: string;
  timeoutMs?: number;
}

export class InternalClient {
  constructor(private readonly opts: InternalClientOptions) {}

  async request<T>(method: string, path: string, body?: unknown, ctx: CallContext = {}): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ctx.timeoutMs ?? this.opts.timeoutMs ?? 5_000);
    try {
      const iam = await cabecerasCloudRun(this.opts.baseUrl);
      const res = await fetch(this.opts.baseUrl.replace(/\/$/, '') + path, {
        method,
        headers: {
          ...iam,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          'x-service-token': this.opts.serviceToken,
          ...(ctx.requestId ? { 'x-request-id': ctx.requestId } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      const json: unknown = text ? JSON.parse(text) : undefined;
      if (!res.ok) {
        const p = (json ?? {}) as { title?: string; detail?: string; type?: string };
        throw new AppError(
          res.status,
          p.title ?? 'Error en servicio',
          p.detail ?? `${this.opts.service} respondió ${res.status}`,
          {
            type: p.type?.split('/').pop(),
          },
        );
      }
      return json as T;
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw serviceUnavailable(`El servicio ${this.opts.service} no respondió.`);
    } finally {
      clearTimeout(timer);
    }
  }

  get<T>(path: string, ctx?: CallContext) {
    return this.request<T>('GET', path, undefined, ctx);
  }

  post<T>(path: string, body: unknown, ctx?: CallContext) {
    return this.request<T>('POST', path, body, ctx);
  }
}
