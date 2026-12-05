// Server-Sent Events sobre la respuesta de un POST. Cabeceras inmediatas, eventos con nombre y un latido
// (`: ping`) cada ~3 s sin otra escritura, para que ningún proxy corte ni retenga la conexión.
import type { ServerResponse } from 'node:http';

export type EventoSSE =
  | { tipo: 'delta'; texto: string }
  | { tipo: 'status'; mensaje: string }
  | { tipo: 'error'; mensaje: string; codigo: string; requestId: string }
  | { tipo: 'done' };

export interface Emisor {
  enviar(e: EventoSSE): void;
  cerrar(): void;
  readonly cerrado: boolean;
}

export const LATIDO_MS = 3_000;

export function cabecerasSSE(requestId: string): Record<string, string> {
  return {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
    connection: 'keep-alive',
    'x-request-id': requestId,
  };
}

/** Serializa un evento. Los datos van como JSON en una sola línea (sin saltos que rompan el formato SSE). */
export function formatoSSE(e: EventoSSE): string {
  const { tipo, ...datos } = e;
  return `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`;
}

export function crearEmisor(res: ServerResponse, requestId: string, latidoMs = LATIDO_MS): Emisor {
  res.writeHead(200, cabecerasSSE(requestId));
  res.flushHeaders();
  // Un primer comentario obliga a los proxies (gateway, Caddy) a reenviar ya las cabeceras, sin esperar al modelo.
  res.write(': conectado\n\n');
  let cerrado = false;
  let ultima = Date.now();
  const escribir = (s: string) => {
    if (cerrado || res.writableEnded || res.destroyed) return;
    res.write(s);
    ultima = Date.now();
  };
  const latido = setInterval(() => {
    if (Date.now() - ultima >= latidoMs - 50) escribir(': ping\n\n');
  }, latidoMs);
  latido.unref();
  return {
    enviar: (e) => escribir(formatoSSE(e)),
    cerrar: () => {
      if (cerrado) return;
      cerrado = true;
      clearInterval(latido);
      if (!res.writableEnded) res.end();
    },
    get cerrado() {
      return cerrado || res.writableEnded || res.destroyed;
    },
  };
}
