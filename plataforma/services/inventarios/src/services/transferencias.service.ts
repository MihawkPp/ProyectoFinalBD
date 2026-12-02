// Transferencias entre almacenes: SOLICITADA → DESPACHADA → RECIBIDA; CANCELADA solo desde SOLICITADA.
// Stock y transferencias viven en la misma base: despachar y recibir son una sola transacción local.
import {
  conflict,
  forbidden,
  notFound,
  pageOf,
  sedeDeAlcance,
  todayBogota,
  unprocessable,
  withTransaction,
  type AuthUser,
  type DbPool,
} from '@empresa/shared';
import type { Snapshot } from '../clients/catalogo.client';
import type { TransferenciaRow, TransferenciasRepository } from '../repositories/transferencias.repo';
import type { InventariosService } from './inventarios.service';

type Estado = TransferenciaRow['estado'];

/** Transiciones permitidas (la base además lo valida con ck_transf_estado_fechas). */
export const TRANSICIONES: Record<Estado, Estado[]> = {
  SOLICITADA: ['DESPACHADA', 'CANCELADA'],
  DESPACHADA: ['RECIBIDA'],
  RECIBIDA: [],
  CANCELADA: [],
};

const ACCION: Record<Estado, string> = {
  SOLICITADA: 'solicitar',
  DESPACHADA: 'despachar',
  RECIBIDA: 'recibir',
  CANCELADA: 'cancelar',
};

export function assertTransicion(actual: Estado, nuevo: Estado) {
  if (!TRANSICIONES[actual].includes(nuevo)) {
    throw conflict(
      `No se puede ${ACCION[nuevo]} una transferencia en estado ${actual}.` +
        (nuevo === 'CANCELADA' && actual === 'DESPACHADA'
          ? ' Ya salió mercancía del origen: debe recibirse en el destino.'
          : ''),
      { estado: actual },
    );
  }
}

export class TransferenciasService {
  constructor(
    private readonly pool: DbPool,
    private readonly repo: TransferenciasRepository,
    private readonly inv: InventariosService,
    private readonly corte: string,
  ) {}

  private almacenesDeSede(s: Snapshot, idSede: number): number[] {
    return [...s.almacenes.values()].filter((a) => a.id_sede === idSede).map((a) => a.id_almacen);
  }

  private enriquecer(t: TransferenciaRow, s: Snapshot) {
    const o = s.almacenes.get(t.id_almacen_origen);
    const d = s.almacenes.get(t.id_almacen_destino);
    return {
      ...t,
      almacen_origen: o?.nombre ?? null,
      sede_origen: o?.sede ?? null,
      id_sede_origen: o?.id_sede ?? null,
      almacen_destino: d?.nombre ?? null,
      sede_destino: d?.sede ?? null,
      id_sede_destino: d?.id_sede ?? null,
      con_diferencias:
        t.estado === 'RECIBIDA' &&
        t.unidades_recibidas !== null &&
        t.unidades_recibidas !== t.unidades_enviadas,
    };
  }

  /** INVENTARIO ve la transferencia si el origen O el destino es de su sede. */
  private assertVisible(
    user: AuthUser,
    s: Snapshot,
    t: { id_almacen_origen: number; id_almacen_destino: number },
  ) {
    const sede = sedeDeAlcance(user, 'inventarios');
    if (sede === null) return;
    const ids = this.almacenesDeSede(s, sede);
    if (!ids.includes(t.id_almacen_origen) && !ids.includes(t.id_almacen_destino))
      throw forbidden('La transferencia no involucra almacenes de su sede.');
  }

  private assertLado(
    user: AuthUser,
    s: Snapshot,
    idAlmacen: number,
    lado: 'origen' | 'destino',
    accion: string,
  ) {
    const sede = sedeDeAlcance(user, 'inventarios');
    if (sede === null) return;
    if (s.almacenes.get(idAlmacen)?.id_sede !== sede)
      throw forbidden(`Solo puede ${accion} transferencias cuyo ${lado} sea un almacén de su sede.`);
  }

  async listar(
    user: AuthUser,
    f: {
      estado?: string;
      id_sede?: number;
      id_almacen_origen?: number;
      id_almacen_destino?: number;
      desde?: string;
      hasta?: string;
      page: number;
      pageSize: number;
      sort?: string;
    },
    requestId?: string,
  ) {
    const s = await this.inv.catalogo.snapshot(requestId);
    const propia = sedeDeAlcance(user, 'inventarios');
    if (propia !== null && f.id_sede !== undefined && f.id_sede !== propia)
      throw forbidden('Solo puede consultar transferencias de su sede.');
    const sede = propia ?? f.id_sede;
    const { rows, total } = await this.repo.list({
      ...f,
      almacenesSede: sede !== undefined ? this.almacenesDeSede(s, sede) : undefined,
    });
    return pageOf(
      rows.map((t) => this.enriquecer(t, s)),
      total,
      f,
    );
  }

  async detalle(user: AuthUser, id: number, requestId?: string) {
    const s = await this.inv.catalogo.snapshot(requestId);
    const t = await this.repo.find(id);
    if (!t) throw notFound('La transferencia no existe.');
    this.assertVisible(user, s, t);
    const lineas = (await this.repo.detalle(id)).map((l) => {
      const p = s.productos.get(l.id_producto);
      return {
        ...l,
        sku: p?.sku ?? null,
        producto: p?.nombre ?? null,
        diferencia: l.cantidad_recibida === null ? null : l.cantidad_recibida - l.cantidad_enviada,
      };
    });
    const hoy = todayBogota();
    const dias = (desde: string, hasta: string) =>
      Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
    return {
      ...this.enriquecer(t, s),
      dias_en_transito:
        t.estado === 'DESPACHADA' && t.fecha_despacho
          ? {
              hoy: dias(t.fecha_despacho, hoy),
              corte: dias(t.fecha_despacho, this.corte),
              fecha_corte: this.corte,
            }
          : null,
      lineas,
    };
  }

  async crear(
    user: AuthUser,
    b: {
      id_almacen_origen: number;
      id_almacen_destino: number;
      items: { id_producto: number; cantidad: number }[];
    },
    requestId?: string,
  ) {
    const { a: origen } = await this.inv.almacen(b.id_almacen_origen, requestId);
    const { a: destino, s: s0 } = await this.inv.almacen(b.id_almacen_destino, requestId);
    const errores = [
      ...(origen.estado !== 'ACTIVO' ? [{ campo: 'id_almacen_origen', mensaje: 'Almacén inactivo' }] : []),
      ...(destino.estado !== 'ACTIVO' ? [{ campo: 'id_almacen_destino', mensaje: 'Almacén inactivo' }] : []),
    ];
    if (errores.length) throw unprocessable('Los almacenes deben estar activos.', errores);
    this.assertVisible(user, s0, b);
    // Una sola línea por producto (PK de detalle_transferencia): se fusionan las repetidas.
    const porProducto = new Map<number, number>();
    for (const i of b.items)
      porProducto.set(i.id_producto, (porProducto.get(i.id_producto) ?? 0) + i.cantidad);
    const items = [...porProducto].map(([id_producto, cantidad]) => ({ id_producto, cantidad }));
    await this.inv.productos(
      items.map((i) => i.id_producto),
      requestId,
    );
    const id = await withTransaction(this.pool, (db) =>
      this.repo.insert(db, { ...b, fecha_solicitud: todayBogota() }, items),
    );
    return this.detalle(user, id, requestId);
  }

  async despachar(user: AuthUser, id: number, requestId?: string) {
    const s = await this.inv.catalogo.snapshot(requestId);
    await withTransaction(this.pool, async (db) => {
      const t = await this.repo.lockEstado(db, id);
      if (!t) throw notFound('La transferencia no existe.');
      this.assertVisible(user, s, t);
      this.assertLado(user, s, t.id_almacen_origen, 'origen', 'despachar');
      assertTransicion(t.estado, 'DESPACHADA');
      const origen = s.almacenes.get(t.id_almacen_origen);
      if (!origen) throw unprocessable('El almacén de origen ya no existe en catálogo.');
      const lineas = await this.repo.detalle(id, db);
      await this.inv.motor.aplicar(
        db,
        'SALIDA',
        lineas.map((l) => ({
          id_sede: origen.id_sede,
          id_almacen: t.id_almacen_origen,
          id_producto: l.id_producto,
          cantidad: l.cantidad_enviada,
        })),
        { referencia: `transferencia:${id}:despacho`, clave: null, idUsuario: user.idUsuario, snapshot: s },
      );
      await this.repo.despachar(db, id, todayBogota());
    });
    return this.detalle(user, id, requestId);
  }

  async recibir(
    user: AuthUser,
    id: number,
    b: { items: { id_producto: number; cantidad_recibida: number }[] },
    requestId?: string,
  ) {
    const s = await this.inv.catalogo.snapshot(requestId);
    await withTransaction(this.pool, async (db) => {
      const t = await this.repo.lockEstado(db, id);
      if (!t) throw notFound('La transferencia no existe.');
      this.assertVisible(user, s, t);
      this.assertLado(user, s, t.id_almacen_destino, 'destino', 'recibir');
      assertTransicion(t.estado, 'RECIBIDA');
      const destino = s.almacenes.get(t.id_almacen_destino);
      if (!destino) throw unprocessable('El almacén de destino ya no existe en catálogo.');
      const lineas = await this.repo.detalle(id, db);
      const recibido = new Map(b.items.map((i) => [i.id_producto, i.cantidad_recibida]));
      const errores = [];
      for (const l of lineas) {
        const c = recibido.get(l.id_producto);
        if (c === undefined)
          errores.push({ campo: `items.${l.id_producto}`, mensaje: 'Falta la cantidad recibida' });
        else if (c > l.cantidad_enviada)
          errores.push({
            campo: `items.${l.id_producto}`,
            mensaje: `No puede recibir más de lo enviado (${l.cantidad_enviada})`,
          });
      }
      for (const idp of recibido.keys())
        if (!lineas.some((l) => l.id_producto === idp))
          errores.push({ campo: `items.${idp}`, mensaje: 'El producto no está en la transferencia' });
      if (errores.length) throw unprocessable('Revise las cantidades recibidas.', errores);

      const entradas = lineas
        .map((l) => ({
          id_sede: destino.id_sede,
          id_almacen: t.id_almacen_destino,
          id_producto: l.id_producto,
          cantidad: recibido.get(l.id_producto)!,
        }))
        .filter((i) => i.cantidad > 0);
      if (entradas.length)
        await this.inv.motor.aplicar(db, 'ENTRADA', entradas, {
          referencia: `transferencia:${id}:recepcion`,
          clave: null,
          idUsuario: user.idUsuario,
          snapshot: s,
        });
      await this.repo.recibir(
        db,
        id,
        todayBogota(),
        lineas.map((l) => ({ id_producto: l.id_producto, cantidad_recibida: recibido.get(l.id_producto)! })),
      );
    });
    return this.detalle(user, id, requestId);
  }

  async cancelar(user: AuthUser, id: number, requestId?: string) {
    const s = await this.inv.catalogo.snapshot(requestId);
    await withTransaction(this.pool, async (db) => {
      const t = await this.repo.lockEstado(db, id);
      if (!t) throw notFound('La transferencia no existe.');
      this.assertVisible(user, s, t);
      assertTransicion(t.estado, 'CANCELADA');
      await this.repo.cancelar(db, id);
    });
    return this.detalle(user, id, requestId);
  }

  async enTransito(user: AuthUser, requestId?: string) {
    const s = await this.inv.catalogo.snapshot(requestId);
    const sede = sedeDeAlcance(user, 'inventarios');
    const rows = await this.repo.enTransito(
      todayBogota(),
      this.corte,
      sede !== null ? this.almacenesDeSede(s, sede) : undefined,
    );
    return {
      fecha_corte: this.corte,
      data: rows.map((r) => ({
        ...r,
        almacen_origen: s.almacenes.get(r.id_almacen_origen)?.nombre ?? null,
        almacen_destino: s.almacenes.get(r.id_almacen_destino)?.nombre ?? null,
        sku: s.productos.get(r.id_producto)?.sku ?? null,
        producto: s.productos.get(r.id_producto)?.nombre ?? null,
      })),
    };
  }
}
