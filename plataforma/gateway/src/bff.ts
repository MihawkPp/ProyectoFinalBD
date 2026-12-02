// BFF (backend for frontend): arma en el gateway las pantallas que necesitan varios servicios.
// - Cada servicio de apoyo tiene su propio tiempo límite (5 s; reportes, REPORTES_TIMEOUT_MS).
// - Si uno falla, sus campos llegan en null y su nombre en `parcial`: la pantalla se muestra igual.
// - Las llamadas a reportes y ventas reenvían el token del usuario (cada servicio vuelve a aplicar su
//   matriz y su alcance de sede); catálogo e identidad se consultan por la red interna.
import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  AppError,
  InternalClient,
  bearer,
  cabecerasCloudRun,
  forbidden,
  puede,
  unauthorized,
  verifyAccessToken,
  type AuthUser,
  type Dominio,
  type ServiceApp,
} from '@empresa/shared';
import type { FastifyRequest } from 'fastify';
import type { Config } from './config';

export const APOYO_TIMEOUT_MS = 5_000;

interface Pagina<T> {
  data: T[];
  total: number;
  fecha_corte?: string;
}

type Fetcher = typeof fetch;

/** GET a un servicio con el token del usuario. Errores 4xx/5xx se convierten en AppError con su detalle. */
async function getComoUsuario<T>(
  f: Fetcher,
  base: string,
  path: string,
  req: FastifyRequest,
  timeoutMs: number,
  servicio: string,
): Promise<T> {
  let res: Response;
  try {
    res = await f(base.replace(/\/$/, '') + path, {
      headers: {
        ...(await cabecerasCloudRun(base)),
        authorization: req.headers.authorization ?? '',
        'x-request-id': req.id,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new AppError(503, 'Servicio no disponible', `El servicio ${servicio} no respondió.`, {
      type: 'servicio-no-disponible',
    });
  }
  const body = (await res.json().catch(() => ({}))) as { title?: string; detail?: string };
  if (!res.ok)
    throw new AppError(
      res.status,
      body.title ?? 'Error',
      body.detail ?? `${servicio} respondió ${res.status}`,
    );
  return body as T;
}

const valor = <T>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null);

// ---------- dashboard ----------

interface VentaMes {
  id_sede: number;
  sede_nombre: string;
  periodo: string;
  total_pedidos: number;
  total_vendido: string;
}
interface Corporativo {
  id_sede: number;
  sede_nombre: string;
  pedidos_pendientes: number;
  cartera_pendiente: string;
  total_facturado: string;
}
interface Transito {
  id_transferencia: number;
  cantidad_enviada: number;
}

const suma = (xs: string[]) => xs.reduce((a, x) => a.plus(x), new Decimal(0));

/** Arma el tablero a partir de las respuestas de reportes (función pura: se prueba sin red). */
export function armarDashboard(p: {
  fechaCorte: string;
  ventas: Pagina<VentaMes> | null;
  corporativo: Pagina<Corporativo> | null;
  alertas: Pagina<Record<string, unknown>> | null;
  pendientes: Pagina<Record<string, unknown>> | null;
  transito: Pagina<Transito> | null;
}) {
  const corte = p.fechaCorte.slice(0, 7);
  const parcial: string[] = [];
  if (!p.ventas) parcial.push('ventas-mensuales');
  if (!p.corporativo) parcial.push('corporativo');
  if (!p.alertas) parcial.push('alertas-reabastecimiento');
  if (!p.pendientes) parcial.push('pedidos-pendientes');
  if (!p.transito) parcial.push('transferencias-en-transito');

  // Serie mensual (todas las sedes) hasta la fecha de corte.
  let serie: {
    periodo: string;
    total_vendido: string;
    total_pedidos: number;
    variacion_pct: string | null;
  }[] = [];
  let porSede: { id_sede: number; sede: string; total_vendido: string; total_pedidos: number }[] = [];
  let periodo: string | null = null;
  if (p.ventas) {
    const filas = p.ventas.data.filter((v) => v.periodo <= corte);
    const meses = [...new Set(filas.map((v) => v.periodo))].sort();
    let anterior: Decimal | null = null;
    serie = meses.map((m) => {
      const del = filas.filter((v) => v.periodo === m);
      const total = suma(del.map((v) => v.total_vendido));
      const variacion =
        anterior && !anterior.isZero() ? total.minus(anterior).div(anterior).times(100).toFixed(1) : null;
      anterior = total;
      return {
        periodo: m,
        total_vendido: total.toFixed(2),
        total_pedidos: del.reduce((a, v) => a + Number(v.total_pedidos), 0),
        variacion_pct: variacion,
      };
    });
    periodo = meses.at(-1) ?? null;
    porSede = filas
      .filter((v) => v.periodo === periodo)
      .map((v) => ({
        id_sede: v.id_sede,
        sede: v.sede_nombre,
        total_vendido: new Decimal(v.total_vendido).toFixed(2),
        total_pedidos: Number(v.total_pedidos),
      }))
      .sort((a, b) => a.id_sede - b.id_sede);
  }
  const ultimo = serie.at(-1) ?? null;

  return {
    fecha_corte: p.fechaCorte,
    periodo,
    kpis: {
      ventas_periodo: ultimo
        ? {
            periodo: ultimo.periodo,
            total_vendido: ultimo.total_vendido,
            variacion_pct: ultimo.variacion_pct,
          }
        : null,
      pedidos_pendientes: p.pendientes ? p.pendientes.total : null,
      cartera_pendiente: p.corporativo
        ? suma(p.corporativo.data.map((c) => c.cartera_pendiente ?? '0')).toFixed(2)
        : null,
      productos_en_alerta: p.alertas ? p.alertas.total : null,
      transferencias_en_transito: p.transito
        ? {
            transferencias: new Set(p.transito.data.map((t) => t.id_transferencia)).size,
            unidades: p.transito.data.reduce((a, t) => a + Number(t.cantidad_enviada), 0),
          }
        : null,
    },
    ventas_mensuales: p.ventas ? serie : null,
    ventas_por_sede: p.ventas ? porSede : null,
    alertas: p.alertas ? p.alertas.data : null,
    pedidos_antiguos: p.pendientes ? p.pendientes.data : null,
    parcial,
  };
}

export interface BffDeps {
  fetch?: Fetcher;
}

export async function bffRoutes(app: ServiceApp, config: Config, deps: BffDeps = {}) {
  const f = deps.fetch ?? fetch;

  const exigir = (dominio: Dominio) => async (req: FastifyRequest) => {
    const token = bearer(req);
    if (!token) throw unauthorized();
    req.user = await verifyAccessToken(token, config.JWT_SECRET);
    if (!puede(req.user.rol, dominio, 'leer')) throw forbidden();
  };

  const reportes = <T>(req: FastifyRequest, path: string) =>
    getComoUsuario<T>(
      f,
      config.upstreams.reportes,
      `/v1/${path}`,
      req,
      config.REPORTES_TIMEOUT_MS,
      'reportes',
    );

  app.get('/api/bff/dashboard', { onRequest: exigir('reportes') }, async (req) => {
    const r = await Promise.allSettled([
      reportes<Pagina<VentaMes>>(req, 'ventas-mensuales?pageSize=200&sort=periodo'),
      reportes<Pagina<Corporativo>>(req, 'corporativo?pageSize=50'),
      reportes<Pagina<Record<string, unknown>>>(req, 'alertas-reabastecimiento?pageSize=8'),
      reportes<Pagina<Record<string, unknown>>>(req, 'pedidos-pendientes?pageSize=8&sort=fecha_pedido'),
      reportes<Pagina<Transito>>(req, 'transferencias-en-transito?pageSize=200'),
    ]);
    const [ventas, corporativo, alertas, pendientes, transito] = [
      valor(r[0]),
      valor(r[1]),
      valor(r[2]),
      valor(r[3]),
      valor(r[4]),
    ];
    if (r.every((x) => x.status === 'rejected')) {
      const e = (r[0] as PromiseRejectedResult).reason;
      throw e instanceof AppError
        ? e
        : new AppError(503, 'Servicio no disponible', 'El servicio de reportes no respondió.');
    }
    const fechaCorte =
      [ventas, corporativo, alertas, pendientes, transito].find((x) => x?.fecha_corte)?.fecha_corte ??
      '2026-10-31';
    for (const [i, x] of r.entries())
      if (x.status === 'rejected')
        req.log.warn({ parte: i, err: { message: (x.reason as Error).message } }, 'dashboard parcial');
    return armarDashboard({ fechaCorte, ventas, corporativo, alertas, pendientes, transito });
  });

  // ---------- detalle de pedido enriquecido ----------
  const catalogo = new InternalClient({
    baseUrl: config.upstreams.catalogo,
    serviceToken: config.INTERNAL_SERVICE_TOKEN,
    service: 'catalogo',
    timeoutMs: APOYO_TIMEOUT_MS,
  });
  const identidad = new InternalClient({
    baseUrl: config.upstreams.identidad,
    serviceToken: config.INTERNAL_SERVICE_TOKEN,
    service: 'identidad',
    timeoutMs: APOYO_TIMEOUT_MS,
  });
  const params = z.object({
    idSede: z.coerce.number().int().min(1).max(32767),
    idPedido: z.coerce.number().int().min(1),
  });

  app.get('/api/bff/pedidos/:idSede/:idPedido', { onRequest: exigir('ventas') }, async (req) => {
    const pr = params.safeParse(req.params);
    if (!pr.success) throw new AppError(400, 'Solicitud inválida', 'Pedido inválido.');
    const { idSede, idPedido } = pr.data;
    // El pedido es el recurso principal: si ventas falla (403, 404, caída), se responde ese error.
    const pedido = await getComoUsuario<
      { id_cliente: number; id_empleado: number } & Record<string, unknown>
    >(
      f,
      config.upstreams.ventas,
      `/v1/pedidos/${idSede}/${idPedido}`,
      req,
      config.UPSTREAM_TIMEOUT_MS,
      'ventas',
    );
    const [cliente, vendedor] = await Promise.allSettled([
      catalogo.get<Record<string, unknown>>(`/internal/clientes/${pedido.id_cliente}`, { requestId: req.id }),
      identidad
        .post<Record<string, unknown>[]>(
          '/internal/empleados/lookup',
          { ids: [pedido.id_empleado] },
          {
            requestId: req.id,
          },
        )
        .then((xs) => xs[0] ?? null),
    ]);
    const parcial = [
      ...(cliente.status === 'rejected' ? ['catalogo'] : []),
      ...(vendedor.status === 'rejected' ? ['identidad'] : []),
    ];
    return {
      ...pedido,
      cliente_detalle: valor(cliente),
      vendedor_detalle: valor(vendedor),
      parcial,
    };
  });
}

export type { AuthUser };
