// Saga de recepción de mercancía (compras → inventarios). No hay transacción distribuida:
//  1) T1 local: bloquea la orden, valida lo pendiente y registra el paso en app_outbox con una clave
//     determinista `recepcion:<orden>:<n>` (n = número de la recepción dentro de la orden).
//  2) Llama a inventarios (ENTRADA al almacén destino) con esa clave: es idempotente.
//  3) T2 local: inserta la recepción, actualiza el estado de la orden y marca el paso COMPLETADO.
// Si 2) responde un error definitivo (4xx), el paso queda FALLIDO y la orden no cambia.
// Si inventarios no responde, o si 3) falla, el paso queda PENDIENTE: el reintento (petición del usuario
// con las mismas cantidades o el proceso en segundo plano) repite 2) con la misma clave —inventarios
// devuelve la respuesta guardada, sin sumar dos veces— y luego 3).
import {
  AppError,
  IdempotencyStore,
  claveIdempotencia,
  conflict,
  hashCuerpo,
  notFound,
  serviceUnavailable,
  todayBogota,
  unprocessable,
  withTransaction,
  type EventoRow,
  type OutboxRepository,
  type AuthUser,
  type DbPool,
  type ProblemFieldError,
} from '@empresa/shared';
import type { InventariosPort } from '../clients/inventarios.client';
import type { OrdenesRepository } from '../repositories/ordenes.repo';

import type { RecepcionBody } from '../schemas';
import type { OrdenesService } from './ordenes.service';

export interface PayloadRecepcion {
  id_orden_compra: number;
  numero: number;
  id_almacen_destino: number;
  items: { id_producto: number; cantidad: number }[];
  id_usuario: number;
  /** Clave Idempotency-Key del cliente, para guardar la respuesta al completar. */
  clave_cliente?: string;
  resultado?: { id_recepcion: number };
}

export type Resultado = { status: number; body: unknown; repetida: boolean };

/** Puntos de falla simulables en pruebas (consistencia entre servicios). */
export interface Fallas {
  antesDeConfirmar?: () => void | Promise<void>;
}

/** Hash estable de las líneas (JSONB reordena las claves de los objetos guardados). */
const hashItems = (items: { id_producto: number; cantidad: number }[]) =>
  hashCuerpo(items.map((i) => [i.id_producto, i.cantidad]));

const esDefinitivo = (e: unknown) => e instanceof AppError && e.status >= 400 && e.status < 500;

export class RecepcionesService {
  private readonly idem = new IdempotencyStore();

  constructor(
    private readonly pool: DbPool,
    private readonly repo: OrdenesRepository,
    private readonly outbox: OutboxRepository,
    private readonly inventarios: InventariosPort,
    private readonly ordenes: OrdenesService,
    private readonly fallas: Fallas = {},
  ) {}

  async registrar(
    user: AuthUser,
    idOrden: number,
    b: RecepcionBody,
    idemHeader?: string,
    requestId?: string,
  ): Promise<Resultado> {
    // Una línea por producto; las cantidades 0 se omiten (la base exige > 0).
    const porProducto = new Map<number, number>();
    for (const i of b.items)
      porProducto.set(i.id_producto, (porProducto.get(i.id_producto) ?? 0) + i.cantidad_recibida);
    const items = [...porProducto]
      .filter(([, c]) => c > 0)
      .map(([id_producto, cantidad]) => ({ id_producto, cantidad }))
      .sort((a, b) => a.id_producto - b.id_producto);
    if (items.length === 0)
      throw unprocessable('Indique al menos un producto con cantidad recibida mayor que 0.', [
        { campo: 'items', mensaje: 'Todas las cantidades son 0' },
      ]);

    // ---- T1: validar y registrar el paso de la saga ----
    const t1 = await withTransaction(this.pool, async (db) => {
      let claveCliente: string | undefined;
      if (idemHeader) {
        const ini = await this.idem.iniciar(
          db,
          claveIdempotencia(`POST /ordenes/${idOrden}/recepciones`, user.idUsuario, idemHeader),
          'POST /v1/ordenes/:id/recepciones',
          hashItems(items),
        );
        if (ini.tipo === 'repetida') return { repetida: ini.body as { id_recepcion: number } };
        claveCliente = ini.clave;
      }
      const o = await this.repo.lock(db, idOrden);
      if (!o) throw notFound('La orden de compra no existe.');
      if (o.estado !== 'EMITIDA' && o.estado !== 'PARCIAL')
        throw conflict(`La orden está ${o.estado}: no admite más recepciones.`);

      const lineas = new Map((await this.repo.lineas(idOrden, db)).map((l) => [l.id_producto, l]));
      const errores: ProblemFieldError[] = [];
      for (const i of items) {
        const l = lineas.get(i.id_producto);
        if (!l) errores.push({ campo: `items.${i.id_producto}`, mensaje: 'El producto no está en la orden' });
        else if (i.cantidad > l.cantidad_pendiente)
          errores.push({
            campo: `items.${i.id_producto}`,
            mensaje: `Pendiente ${l.cantidad_pendiente}, recibido ${i.cantidad}`,
          });
      }
      if (errores.length) throw unprocessable('No se puede recibir más de lo pendiente.', errores);

      const numero = (await this.repo.contarRecepciones(db, idOrden)) + 1;
      const clave = `recepcion:${idOrden}:${numero}`;
      const payload: PayloadRecepcion = {
        id_orden_compra: idOrden,
        numero,
        id_almacen_destino: o.id_almacen_destino,
        items,
        id_usuario: user.idUsuario,
        clave_cliente: claveCliente,
      };
      const previo = await this.outbox.findByClave<PayloadRecepcion>(db, clave, true);
      if (previo && previo.estado !== 'FALLIDO') {
        // Paso anterior sin confirmar (inventarios no respondió o falló el registro local).
        if (hashItems(previo.payload.items) !== hashItems(items))
          throw conflict(
            'Hay una recepción anterior de esta orden pendiente de confirmar con inventarios, con otras cantidades. ' +
              'Se completa sola en unos minutos; también puede reintentarla con las mismas cantidades.',
            { pendiente: previo.payload.items },
          );
        await this.outbox.reservar(db, previo.id_evento);
        return {
          evento: {
            ...previo,
            payload: { ...previo.payload, clave_cliente: claveCliente ?? previo.payload.clave_cliente },
          },
        };
      }
      const evento = await this.outbox.registrar(db, {
        agregado: 'recepcion',
        referencia: `${idOrden}:${numero}`,
        operacion: 'recibir',
        clave,
        payload,
      });
      return { evento };
    });
    if ('repetida' in t1)
      return { status: 201, body: await this.respuesta(idOrden, t1.repetida!.id_recepcion), repetida: true };
    return this.ejecutar(t1.evento, requestId);
  }

  /** Pasos 2 y 3 (también los usa el reintento en segundo plano). */
  async ejecutar(evento: EventoRow<PayloadRecepcion>, requestId?: string): Promise<Resultado> {
    const p = evento.payload;
    // ---- 2: entrada en inventarios (idempotente por clave) ----
    try {
      await this.inventarios.movimiento(
        {
          tipo: 'ENTRADA',
          items: p.items.map((i) => ({ id_almacen: p.id_almacen_destino, ...i })),
          referencia: `orden:${p.id_orden_compra}:recepcion:${p.numero}`,
          idempotencyKey: evento.clave_idempotencia,
          id_usuario: p.id_usuario,
        },
        requestId,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (esDefinitivo(e)) {
        await this.outbox.fallido(evento.id_evento, msg);
        const err = e as AppError;
        if (p.clave_cliente) await this.terminarCliente(p.clave_cliente, err.status, { detail: err.message });
        throw new AppError(
          err.status === 409 ? 409 : 422,
          'Inventarios rechazó la entrada',
          `Inventarios rechazó la entrada de mercancía: ${err.message}`,
        );
      }
      await this.outbox.posponer(evento.id_evento, msg);
      if (p.clave_cliente) await this.terminarCliente(p.clave_cliente, 503, { detail: msg });
      throw serviceUnavailable(
        'Inventarios no respondió: la orden no cambió. La recepción quedó en cola y se completará sola cuando ' +
          'inventarios vuelva (o reintente con las mismas cantidades).',
      );
    }

    // ---- 3: registro local ----
    try {
      return await withTransaction(this.pool, async (db) => {
        const o = await this.repo.lock(db, p.id_orden_compra);
        const actual = await this.outbox.findByClave<PayloadRecepcion>(db, evento.clave_idempotencia, true);
        if (!o || !actual) throw notFound('La orden de compra no existe.');
        if (actual.estado === 'COMPLETADO') {
          // Otro intento (petición o reintento) ya lo registró.
          return { id: actual.payload.resultado?.id_recepcion, repetida: true };
        }
        await this.fallas.antesDeConfirmar?.();
        const lineas = await this.repo.lineas(p.id_orden_compra, db);
        const recibido = new Map(p.items.map((i) => [i.id_producto, i.cantidad]));
        const completa = lineas.every((l) => l.cantidad_pendiente - (recibido.get(l.id_producto) ?? 0) <= 0);
        const idRecepcion = await this.repo.insertRecepcion(
          db,
          p.id_orden_compra,
          todayBogota(),
          completa ? 'COMPLETA' : 'PARCIAL',
          p.items,
        );
        await this.repo.setEstado(db, p.id_orden_compra, completa ? 'RECIBIDA' : 'PARCIAL');
        await this.outbox.completar(db, evento.id_evento, { id_recepcion: idRecepcion });
        // Se guarda la referencia; la respuesta completa se arma después del COMMIT (también al repetir).
        if (p.clave_cliente)
          await this.idem.terminar(db, p.clave_cliente, 201, {
            id_recepcion: idRecepcion,
            id_orden_compra: p.id_orden_compra,
          });
        return { id: idRecepcion, repetida: false };
      }).then(async (r) => ({
        status: 201,
        body: await this.respuesta(p.id_orden_compra, r.id),
        repetida: r.repetida,
      }));
    } catch (e) {
      // La entrada ya está en inventarios: el paso queda PENDIENTE y el reintento lo completa sin duplicar.
      await this.outbox
        .posponer(evento.id_evento, e instanceof Error ? e.message : String(e))
        .catch(() => undefined);
      throw e;
    }
  }

  private async respuesta(idOrden: number, idRecepcion: number | undefined) {
    return { id_recepcion: idRecepcion ?? null, orden: await this.ordenes.detalle(idOrden) };
  }

  private async terminarCliente(clave: string, status: number, body: unknown) {
    await this.idem.terminar(this.pool, clave, status, body).catch(() => undefined);
  }

  /** Reintento en segundo plano de los pasos vencidos. Devuelve cuántos se completaron. */
  async procesarPendientes(): Promise<number> {
    const eventos = await this.outbox.tomarVencidos<PayloadRecepcion>();
    let ok = 0;
    for (const e of eventos) {
      if (e.agregado !== 'recepcion') continue;
      try {
        await this.ejecutar(e);
        ok++;
      } catch {
        // ya quedó registrado en el evento (FALLIDO o pospuesto)
      }
    }
    return ok;
  }
}
