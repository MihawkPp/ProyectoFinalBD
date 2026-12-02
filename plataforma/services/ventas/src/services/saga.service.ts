// Sagas de ventas hacia inventarios (no hay transacción distribuida):
//  - Despachar un pedido: SALIDA del almacén del pedido. Clave `pedido:<sede>:<pedido>:despacho`.
//  - Aprobar una devolución: ENTRADA (NUEVO → almacén del pedido; AVERIADO/INCOMPLETO → almacén de tipo
//    DEVOLUCIONES). Clave `devolucion:<id>:aprobacion`.
// Pasos: (1) T1 local registra el paso en app_outbox (PENDIENTE) con la clave determinista; (2) llamada
// idempotente a inventarios; (3) T2 local cambia el estado y marca el paso COMPLETADO.
// 4xx de inventarios (p. ej. stock insuficiente) → FALLIDO y el documento no cambia. Sin respuesta o fallo
// de (3) → PENDIENTE: el reintento (del usuario o en segundo plano) repite (2) con la misma clave, sin
// mover stock dos veces, y luego (3).
import {
  AppError,
  serviceUnavailable,
  withTransaction,
  type DbPool,
  type EventoRow,
  type OutboxRepository,
  type Queryable,
} from '@empresa/shared';
import type { InventariosPort, MovimientoBody } from '../clients/inventarios.client';
import type { PedidosRepository } from '../repositories/pedidos.repo';
import type { DevolucionesRepository } from '../repositories/devoluciones.repo';

export interface PayloadSaga {
  id_sede: number;
  id_pedido: number;
  id_devolucion?: number;
  id_usuario: number;
  movimiento: Omit<MovimientoBody, 'idempotencyKey' | 'id_usuario'>;
}

export type Operacion = 'despachar' | 'aprobar';

/** Puntos de falla simulables en pruebas (consistencia entre servicios). */
export interface Fallas {
  antesDeConfirmar?: () => void | Promise<void>;
}

export const claveDespacho = (idSede: number, idPedido: number) => `pedido:${idSede}:${idPedido}:despacho`;
export const claveAprobacion = (idDevolucion: number) => `devolucion:${idDevolucion}:aprobacion`;

const esDefinitivo = (e: unknown) => e instanceof AppError && e.status >= 400 && e.status < 500;

const TEXTOS: Record<Operacion, { accion: string; documento: string; cola: string }> = {
  despachar: { accion: 'despachar el pedido', documento: 'El pedido', cola: 'El despacho' },
  aprobar: { accion: 'aprobar la devolución', documento: 'La devolución', cola: 'La aprobación' },
};

export class SagaService {
  constructor(
    private readonly pool: DbPool,
    private readonly pedidos: PedidosRepository,
    private readonly devoluciones: DevolucionesRepository,
    private readonly outbox: OutboxRepository,
    private readonly inventarios: InventariosPort,
    private readonly fallas: Fallas = {},
  ) {}

  /**
   * T1 (dentro de la transacción del llamador, con el documento ya bloqueado): reutiliza un paso pendiente
   * con la misma clave o registra uno nuevo (también si el anterior quedó FALLIDO).
   */
  async registrar(
    db: Queryable,
    op: Operacion,
    clave: string,
    referencia: string,
    payload: PayloadSaga,
  ): Promise<EventoRow<PayloadSaga>> {
    const previo = await this.outbox.findByClave<PayloadSaga>(db, clave, true);
    if (previo && previo.estado !== 'FALLIDO' && previo.estado !== 'COMPLETADO') {
      await this.outbox.reservar(db, previo.id_evento);
      return previo;
    }
    return this.outbox.registrar(db, {
      agregado: op === 'despachar' ? 'pedido' : 'devolucion',
      referencia,
      operacion: op,
      clave,
      payload,
    });
  }

  /** Pasos 2 y 3 (también los usa el reintento en segundo plano). */
  async ejecutar(evento: EventoRow<PayloadSaga>, requestId?: string): Promise<void> {
    const op = evento.operacion as Operacion;
    const p = evento.payload;
    const t = TEXTOS[op];
    // ---- 2: movimiento en inventarios (idempotente por clave) ----
    try {
      await this.inventarios.movimiento(
        { ...p.movimiento, idempotencyKey: evento.clave_idempotencia, id_usuario: p.id_usuario },
        requestId,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (esDefinitivo(e)) {
        await this.outbox.fallido(evento.id_evento, msg);
        const err = e as AppError;
        throw new AppError(
          err.status === 409 ? 409 : 422,
          'Inventarios rechazó el movimiento',
          `No se pudo ${t.accion}: ${err.message}`,
        );
      }
      await this.outbox.posponer(evento.id_evento, msg);
      throw serviceUnavailable(
        `Inventarios no respondió: ${t.documento.toLowerCase()} no cambió. ${t.cola} quedó en cola y se ` +
          'completará solo cuando inventarios vuelva (o vuelva a intentarlo).',
      );
    }

    // ---- 3: registro local ----
    try {
      await withTransaction(this.pool, async (db) => {
        const actual = await this.outbox.findByClave<PayloadSaga>(db, evento.clave_idempotencia, true);
        if (!actual || actual.estado === 'COMPLETADO') return; // otro intento ya lo registró
        await this.fallas.antesDeConfirmar?.();
        if (op === 'despachar') {
          const ped = await this.pedidos.lock(db, p.id_sede, p.id_pedido);
          if (ped?.estado === 'CONFIRMADO')
            await this.pedidos.setEstado(db, p.id_sede, p.id_pedido, 'DESPACHADO');
        } else {
          const dev = await this.devoluciones.lock(db, p.id_devolucion!);
          if (dev?.estado === 'SOLICITADA')
            await this.devoluciones.setEstado(db, p.id_devolucion!, 'APROBADA');
        }
        await this.outbox.completar(db, actual.id_evento, { ok: true });
      });
    } catch (e) {
      // El movimiento ya está en inventarios: el paso queda PENDIENTE y el reintento lo completa sin duplicar.
      await this.outbox
        .posponer(evento.id_evento, e instanceof Error ? e.message : String(e))
        .catch(() => undefined);
      throw e;
    }
  }

  /** Reintento en segundo plano de los pasos vencidos. Devuelve cuántos se completaron. */
  async procesarPendientes(): Promise<number> {
    const eventos = await this.outbox.tomarVencidos<PayloadSaga>();
    let ok = 0;
    for (const e of eventos) {
      try {
        await this.ejecutar(e);
        ok++;
      } catch {
        // ya quedó registrado en el evento (FALLIDO o pospuesto)
      }
    }
    return ok;
  }

  pendiente(clave: string, db: Queryable = this.pool) {
    return this.outbox
      .findByClave<PayloadSaga>(db, clave)
      .then((e) => (e && (e.estado === 'PENDIENTE' || e.estado === 'PROCESANDO') ? e : null));
  }
}
