// Órdenes de compra: listado, detalle, creación, cancelación y compras pendientes.
import Decimal from 'decimal.js';
import {
  IdempotencyStore,
  claveIdempotencia,
  conflict,
  hashCuerpo,
  notFound,
  pageOf,
  todayBogota,
  unprocessable,
  withTransaction,
  type OutboxRepository,
  type AuthUser,
  type DbPool,
  type ProblemFieldError,
} from '@empresa/shared';
import type { CatalogoPort, Snapshot } from '../clients/catalogo.client';
import type { IdentidadPort } from '../clients/identidad.client';
import type { OrdenRow, OrdenesRepository } from '../repositories/ordenes.repo';

import type { OrdenCreate } from '../schemas';

/** Suma días a una fecha 'YYYY-MM-DD' sin pasar por la zona horaria local. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Una sola línea por producto (PK del detalle): se suman cantidades; el costo debe coincidir si se repite. */
export function fusionarLineas(items: OrdenCreate['items']) {
  const m = new Map<number, { id_producto: number; cantidad: number; costo_unitario?: string }>();
  const errores: ProblemFieldError[] = [];
  for (const i of items) {
    const prev = m.get(i.id_producto);
    if (!prev) {
      m.set(i.id_producto, { ...i });
      continue;
    }
    prev.cantidad += i.cantidad;
    if (i.costo_unitario !== undefined) {
      if (prev.costo_unitario !== undefined && !new Decimal(prev.costo_unitario).eq(i.costo_unitario))
        errores.push({ campo: `items.${i.id_producto}`, mensaje: 'Producto repetido con costos distintos' });
      prev.costo_unitario ??= i.costo_unitario;
    }
  }
  if (errores.length) throw unprocessable('Hay productos repetidos con costos distintos.', errores);
  return [...m.values()].sort((a, b) => a.id_producto - b.id_producto);
}

export class OrdenesService {
  private readonly idem = new IdempotencyStore();

  constructor(
    private readonly pool: DbPool,
    private readonly repo: OrdenesRepository,
    private readonly outbox: OutboxRepository,
    readonly catalogo: CatalogoPort,
    private readonly identidad: IdentidadPort,
  ) {}

  enriquecer(o: OrdenRow, s: Snapshot, hoy = todayBogota()) {
    const p = s.proveedores.get(o.id_proveedor);
    const a = s.almacenes.get(o.id_almacen_destino);
    const abierta = o.estado === 'EMITIDA' || o.estado === 'PARCIAL';
    return {
      ...o,
      proveedor: p?.razon_social ?? null,
      almacen_destino: a?.nombre ?? null,
      sede_destino: a?.sede ?? null,
      id_sede_destino: a?.id_sede ?? null,
      vencida: abierta && o.fecha_estimada < hoy,
      progreso:
        o.unidades_solicitadas > 0 ? Math.round((o.unidades_recibidas / o.unidades_solicitadas) * 100) : 0,
    };
  }

  async listar(
    f: {
      estado?: string;
      abiertas?: boolean;
      id_proveedor?: number;
      id_almacen_destino?: number;
      desde?: string;
      hasta?: string;
      q?: string;
      page: number;
      pageSize: number;
      sort?: string;
    },
    requestId?: string,
  ) {
    const s = await this.catalogo.snapshot(requestId);
    let id: number | undefined;
    let proveedores: number[] | undefined;
    if (f.q) {
      const q = f.q.toLowerCase().replace(/^#/, '');
      if (/^\d+$/.test(q)) id = Number(q);
      proveedores = [...s.proveedores.values()]
        .filter((p) => p.razon_social.toLowerCase().includes(q) || p.identificacion.includes(q))
        .map((p) => p.id_proveedor);
    }
    const { rows, total } = await this.repo.list({ ...f, id, proveedores });
    const hoy = todayBogota();
    return pageOf(
      rows.map((o) => this.enriquecer(o, s, hoy)),
      total,
      f,
    );
  }

  async detalle(id: number, requestId?: string) {
    const [s, o] = await Promise.all([this.catalogo.snapshot(requestId), this.repo.find(id)]);
    if (!o) throw notFound('La orden de compra no existe.');
    const [lineas, recepciones, pendiente, empleados] = await Promise.all([
      this.repo.lineas(id),
      this.repo.recepciones(id),
      this.outbox.pendienteDe<{ items: { id_producto: number; cantidad: number }[] }>('recepcion', `${id}:`),
      this.identidad.empleados([o.id_empleado], requestId),
    ]);
    const prod = (idp: number) => s.productos.get(idp);
    return {
      ...this.enriquecer(o, s),
      empleado: empleados.get(o.id_empleado)?.nombre_completo ?? null,
      lineas: lineas.map((l) => ({
        ...l,
        sku: prod(l.id_producto)?.sku ?? null,
        producto: prod(l.id_producto)?.nombre ?? null,
      })),
      recepciones: recepciones.map((r) => ({
        ...r,
        unidades: r.lineas.reduce((a, l) => a + l.cantidad_recibida, 0),
        lineas: r.lineas.map((l) => ({
          ...l,
          sku: prod(l.id_producto)?.sku ?? null,
          producto: prod(l.id_producto)?.nombre ?? null,
        })),
      })),
      /** Recepción enviada a inventarios cuya confirmación sigue en curso (se reintenta sola). */
      recepcion_en_proceso: pendiente
        ? {
            desde: pendiente.creado,
            intentos: pendiente.intentos,
            ultimo_error: pendiente.ultimo_error,
            items: pendiente.payload.items,
          }
        : null,
    };
  }

  async crear(user: AuthUser, b: OrdenCreate, idemHeader?: string, requestId?: string) {
    const items = fusionarLineas(b.items);
    // Validaciones contra catálogo con datos frescos (alguien pudo inactivar algo hace segundos).
    this.catalogo.invalidate();
    const s = await this.catalogo.snapshot(requestId);
    const errores: ProblemFieldError[] = [];
    const prov = s.proveedores.get(b.id_proveedor);
    if (!prov) errores.push({ campo: 'id_proveedor', mensaje: 'El proveedor no existe' });
    else if (prov.estado !== 'ACTIVO')
      errores.push({ campo: 'id_proveedor', mensaje: 'El proveedor está INACTIVO' });
    const alm = s.almacenes.get(b.id_almacen_destino);
    if (!alm) errores.push({ campo: 'id_almacen_destino', mensaje: 'El almacén no existe' });
    else if (alm.estado !== 'ACTIVO')
      errores.push({ campo: 'id_almacen_destino', mensaje: 'El almacén está INACTIVO' });
    for (const i of items) {
      const p = s.productos.get(i.id_producto);
      if (!p)
        errores.push({ campo: `items.${i.id_producto}`, mensaje: `El producto ${i.id_producto} no existe` });
      else if (p.estado !== 'ACTIVO')
        errores.push({
          campo: `items.${i.id_producto}`,
          mensaje: `${p.sku} está INACTIVO: no se puede comprar`,
        });
    }
    if (errores.length) throw unprocessable('Revise el proveedor, el almacén y los productos.', errores);

    // Costo por defecto: costo de referencia del proveedor; si no lo suministra, el costo es obligatorio.
    const costos = new Map(
      (
        await this.catalogo.costos(
          b.id_proveedor,
          items.map((i) => i.id_producto),
          requestId,
        )
      ).map((c) => [c.id_producto, c]),
    );
    const lineas = items.map((i) => {
      const ref = costos.get(i.id_producto);
      const costo = i.costo_unitario ?? ref?.costo_referencia;
      if (costo === undefined)
        errores.push({
          campo: `items.${i.id_producto}`,
          mensaje: `${s.productos.get(i.id_producto)!.sku}: el proveedor no lo suministra; indique el costo`,
        });
      return {
        id_producto: i.id_producto,
        cantidad: i.cantidad,
        costo_unitario: new Decimal(costo ?? 0).toFixed(2),
      };
    });
    if (errores.length) throw unprocessable('Faltan costos unitarios.', errores);

    const hoy = todayBogota();
    const plazo = Math.max(0, ...items.map((i) => costos.get(i.id_producto)?.plazo_entrega_dias ?? 0));
    const fechaEstimada = b.fecha_estimada ?? sumarDias(hoy, plazo || 8);
    if (fechaEstimada < hoy)
      throw unprocessable('La fecha estimada no puede ser anterior a la fecha de la orden.', [
        { campo: 'fecha_estimada', mensaje: `Debe ser ${hoy} o posterior` },
      ]);

    const cuerpo = { ...b, items };
    return withTransaction(this.pool, async (db) => {
      let clave: string | undefined;
      if (idemHeader) {
        const ini = await this.idem.iniciar(
          db,
          claveIdempotencia('POST /ordenes', user.idUsuario, idemHeader),
          'POST /v1/ordenes',
          hashCuerpo(cuerpo),
        );
        if (ini.tipo === 'repetida') return { status: ini.status, body: ini.body, repetida: true };
        clave = ini.clave;
      }
      const id = await this.repo.insert(
        db,
        {
          id_proveedor: b.id_proveedor,
          id_almacen_destino: b.id_almacen_destino,
          id_empleado: user.idEmpleado,
          fecha_orden: hoy,
          fecha_estimada: fechaEstimada,
        },
        lineas,
      );
      const o = (await this.repo.find(id, db))!;
      const body = {
        ...this.enriquecer(o, s, hoy),
        lineas: (await this.repo.lineas(id, db)).map((l) => ({
          ...l,
          sku: s.productos.get(l.id_producto)?.sku ?? null,
          producto: s.productos.get(l.id_producto)?.nombre ?? null,
        })),
      };
      if (clave) await this.idem.terminar(db, clave, 201, body);
      return { status: 201, body, repetida: false };
    });
  }

  /** Solo desde EMITIDA (sin recepciones) y sin una recepción en curso con inventarios. */
  async cancelar(id: number, requestId?: string) {
    await withTransaction(this.pool, async (db) => {
      const o = await this.repo.lock(db, id);
      if (!o) throw notFound('La orden de compra no existe.');
      if (o.estado !== 'EMITIDA')
        throw conflict(
          o.estado === 'PARCIAL'
            ? 'La orden ya tiene recepciones: no se puede cancelar.'
            : `La orden está ${o.estado}: solo se cancela una orden EMITIDA.`,
        );
      if (await this.outbox.pendienteDe('recepcion', `${id}:`))
        throw conflict('Hay una recepción de esta orden en proceso con inventarios: no se puede cancelar.');
      await this.repo.setEstado(db, id, 'CANCELADA');
    });
    return this.detalle(id, requestId);
  }

  async pendientes(
    f: {
      id_proveedor?: number;
      id_almacen_destino?: number;
      id_producto?: number;
      q?: string;
      page: number;
      pageSize: number;
      sort?: string;
    },
    requestId?: string,
  ) {
    const s = await this.catalogo.snapshot(requestId);
    let productos: number[] | undefined;
    if (f.q) {
      const q = f.q.toLowerCase();
      productos = [...s.productos.values()]
        .filter((p) => p.sku.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q))
        .map((p) => p.id_producto);
    }
    const { rows, total, unidades } = await this.repo.pendientes({ ...f, productos });
    const hoy = todayBogota();
    return {
      ...pageOf(
        rows.map((r) => ({
          ...r,
          sku: s.productos.get(r.id_producto)?.sku ?? null,
          producto: s.productos.get(r.id_producto)?.nombre ?? null,
          proveedor: s.proveedores.get(r.id_proveedor)?.razon_social ?? null,
          almacen_destino: s.almacenes.get(r.id_almacen_destino)?.nombre ?? null,
          vencida: r.fecha_estimada < hoy,
        })),
        total,
        f,
      ),
      unidades_pendientes: unidades,
    };
  }
}
