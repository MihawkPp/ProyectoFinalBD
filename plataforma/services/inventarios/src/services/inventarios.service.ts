// Existencias, ajustes, kardex y la ruta interna de movimientos idempotentes.
import {
  forbidden,
  pageOf,
  sedeDeAlcance,
  sha256Hex,
  unprocessable,
  withTransaction,
  type AuthUser,
  type DbPool,
} from '@empresa/shared';
import type { AlmacenCat, CatalogoPort, Snapshot } from '../clients/catalogo.client';
import type {
  IdempotenciaRepository,
  InventarioRow,
  InventariosRepository,
  MovimientosRepository,
} from '../repositories/inventarios.repo';
import type { MovimientosBody } from '../schemas';
import { MotorMovimientos, normalizar } from './movimientos';

export type Nivel = 'AGOTADO' | 'CRITICO' | 'OK';

export function nivelDe(existencia: number, minimo: number): Nivel {
  if (existencia === 0) return 'AGOTADO';
  if (existencia < minimo) return 'CRITICO';
  return 'OK';
}

/** Une los datos de catálogo a una fila de inventario (null si catálogo ya no tiene el registro). */
export function enriquecer(r: InventarioRow, s: Snapshot) {
  const p = s.productos.get(r.id_producto);
  const a = s.almacenes.get(r.id_almacen);
  return {
    ...r,
    sku: p?.sku ?? null,
    producto: p?.nombre ?? null,
    id_categoria: p?.id_categoria ?? null,
    categoria: p?.categoria ?? null,
    estado_producto: p?.estado ?? null,
    almacen: a?.nombre ?? null,
    sede: a?.sede ?? null,
    nivel: nivelDe(r.existencia_actual, r.stock_minimo),
  };
}

export class InventariosService {
  readonly motor: MotorMovimientos;

  constructor(
    private readonly pool: DbPool,
    private readonly inventarios: InventariosRepository,
    private readonly movimientos: MovimientosRepository,
    private readonly idempotencia: IdempotenciaRepository,
    readonly catalogo: CatalogoPort,
  ) {
    this.motor = new MotorMovimientos(inventarios, movimientos);
  }

  /** Almacén desde catálogo; si no está en la instantánea (recién creado), la refresca una vez. */
  async almacen(id: number, requestId?: string): Promise<{ a: AlmacenCat; s: Snapshot }> {
    let s = await this.catalogo.snapshot(requestId);
    let a = s.almacenes.get(id);
    if (!a && 'invalidate' in this.catalogo) {
      (this.catalogo as { invalidate: () => void }).invalidate();
      s = await this.catalogo.snapshot(requestId);
      a = s.almacenes.get(id);
    }
    if (!a)
      throw unprocessable(`El almacén ${id} no existe en catálogo.`, [
        { campo: 'id_almacen', mensaje: 'No existe' },
      ]);
    return { a, s };
  }

  /** Verifica que los productos existan en catálogo (refresca la instantánea una vez si falta alguno). */
  async productos(ids: number[], requestId?: string): Promise<Snapshot> {
    let s = await this.catalogo.snapshot(requestId);
    if (ids.some((id) => !s.productos.has(id)) && 'invalidate' in this.catalogo) {
      (this.catalogo as { invalidate: () => void }).invalidate();
      s = await this.catalogo.snapshot(requestId);
    }
    const falta = ids.find((id) => !s.productos.has(id));
    if (falta !== undefined)
      throw unprocessable(`El producto ${falta} no existe en catálogo.`, [
        { campo: 'id_producto', mensaje: 'No existe' },
      ]);
    return s;
  }

  /** Lectura: INVENTARIO queda en su sede; si pide otra sede explícitamente, 403. */
  sedeLectura(user: AuthUser, pedida?: number): number | undefined {
    const propia = sedeDeAlcance(user, 'inventarios');
    if (propia === null) return pedida;
    if (pedida !== undefined && pedida !== propia)
      throw forbidden('Solo puede consultar el inventario de su sede.');
    return propia;
  }

  assertEscrituraSede(user: AuthUser, idSede: number, accion = 'operar') {
    const propia = sedeDeAlcance(user, 'inventarios');
    if (propia !== null && propia !== idSede) throw forbidden(`Solo puede ${accion} inventario de su sede.`);
  }

  async listar(
    user: AuthUser,
    f: {
      id_sede?: number;
      id_almacen?: number;
      id_producto?: number;
      id_categoria?: number;
      bajoMinimo?: boolean;
      agotado?: boolean;
      q?: string;
      page: number;
      pageSize: number;
      sort?: string;
    },
    requestId?: string,
  ) {
    const s = await this.catalogo.snapshot(requestId);
    const idSede = this.sedeLectura(user, f.id_sede);
    if (f.id_almacen !== undefined && idSede !== undefined) {
      const a = s.almacenes.get(f.id_almacen);
      if (a && a.id_sede !== idSede) throw forbidden('Ese almacén no pertenece a su sede.');
    }
    let productos: number[] | undefined;
    if (f.id_categoria !== undefined || f.q) {
      const q = f.q?.toLowerCase();
      productos = [...s.productos.values()]
        .filter((p) => f.id_categoria === undefined || p.id_categoria === f.id_categoria)
        .filter((p) => !q || p.sku.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q))
        .map((p) => p.id_producto);
    }
    const { rows, total } = await this.inventarios.list({ ...f, id_sede: idSede, productos });
    return pageOf(
      rows.map((r) => enriquecer(r, s)),
      total,
      f,
    );
  }

  async resumen(user: AuthUser, idSede?: number, requestId?: string) {
    const s = await this.catalogo.snapshot(requestId);
    const sedes = new Map([...s.almacenes.values()].map((a) => [a.id_sede, a.sede]));
    const rows = await this.inventarios.resumen(this.sedeLectura(user, idSede));
    return rows.map((r) => ({ ...r, sede: sedes.get(r.id_sede) ?? null }));
  }

  async kardex(user: AuthUser, idAlmacen: number, idProducto: number, p: { page: number; pageSize: number }) {
    const { a } = await this.almacen(idAlmacen);
    this.sedeLectura(user, a.id_sede);
    const { rows, total } = await this.movimientos.kardex(idAlmacen, idProducto, p);
    return pageOf(rows, total, p);
  }

  async ajustar(
    user: AuthUser,
    b: { id_almacen: number; id_producto: number; existencia_nueva: number; motivo: string },
    requestId?: string,
  ) {
    const { a, s } = await this.almacen(b.id_almacen, requestId);
    this.assertEscrituraSede(user, a.id_sede, 'ajustar');
    await this.productos([b.id_producto], requestId);
    const k = { id_sede: a.id_sede, id_almacen: b.id_almacen, id_producto: b.id_producto };
    await withTransaction(this.pool, async (db) => {
      const actual =
        (await this.inventarios.lock(db, [k])).get(`${k.id_sede}:${k.id_almacen}:${k.id_producto}`) ?? 0;
      const delta = b.existencia_nueva - actual;
      if (delta === 0)
        throw unprocessable('La existencia contada es igual a la registrada: no hay nada que ajustar.');
      await this.inventarios.fijar(db, k, b.existencia_nueva);
      await this.movimientos.insert(db, {
        tipo: 'AJUSTE',
        ...k,
        cantidad: delta,
        existencia_resultante: b.existencia_nueva,
        referencia: `ajuste:${k.id_almacen}:${k.id_producto}`,
        clave_idempotencia: null,
        motivo: b.motivo,
        id_usuario: user.idUsuario,
      });
    });
    return enriquecer((await this.inventarios.find(k))!, s);
  }

  /** Existencias de varios productos en un almacén (ventas verifica stock con esto). */
  async existencias(idAlmacen: number, ids: number[], requestId?: string) {
    const { a } = await this.almacen(idAlmacen, requestId);
    const rows = await this.inventarios.existencias(a.id_sede, idAlmacen, ids);
    const m = new Map(rows.map((r) => [r.id_producto, r]));
    return {
      id_almacen: idAlmacen,
      id_sede: a.id_sede,
      existencias: ids.map((id) => ({
        id_producto: id,
        existencia_actual: m.get(id)?.existencia_actual ?? 0,
        stock_minimo: m.get(id)?.stock_minimo ?? 0,
      })),
    };
  }

  /**
   * Movimiento idempotente para otros servicios (compras: ENTRADA al recibir; ventas: SALIDA al despachar,
   * ENTRADA al aprobar devoluciones). Misma clave + mismo cuerpo → misma respuesta, sin mover stock otra vez.
   * Misma clave + otro cuerpo → 422.
   */
  async movimientoIdempotente(
    b: MovimientosBody,
    requestId?: string,
  ): Promise<{ status: number; body: unknown; repetida: boolean }> {
    const items = [];
    let s = await this.catalogo.snapshot(requestId);
    for (const i of b.items) {
      const r = await this.almacen(i.id_almacen, requestId);
      s = await this.productos([i.id_producto], requestId);
      items.push({
        id_sede: r.a.id_sede,
        id_almacen: i.id_almacen,
        id_producto: i.id_producto,
        cantidad: i.cantidad,
      });
    }
    const normal = normalizar(items);
    const hash = sha256Hex(JSON.stringify({ tipo: b.tipo, referencia: b.referencia, items: normal }));

    return withTransaction(this.pool, async (db) => {
      await this.idempotencia.lock(db, b.idempotencyKey);
      const previa = await this.idempotencia.find(db, b.idempotencyKey);
      if (previa) {
        if (previa.hash_solicitud !== hash)
          throw unprocessable('La clave de idempotencia ya se usó con otra solicitud distinta.', [
            { campo: 'idempotencyKey', mensaje: 'Reutilizada con otro contenido' },
          ]);
        return { status: previa.estado_http, body: previa.respuesta, repetida: true };
      }
      // La clave se registra primero (dentro de la misma transacción) para que el kardex la referencie.
      await this.idempotencia.insert(db, {
        clave: b.idempotencyKey,
        alcance: 'movimientos',
        hash_solicitud: hash,
        estado_http: 201,
        respuesta: {},
      });
      const resultados = await this.motor.aplicar(db, b.tipo, normal, {
        referencia: b.referencia,
        clave: b.idempotencyKey,
        idUsuario: b.id_usuario ?? null,
        snapshot: s,
      });
      const body = {
        idempotencyKey: b.idempotencyKey,
        tipo: b.tipo,
        referencia: b.referencia,
        movimientos: resultados,
      };
      await this.idempotencia.setRespuesta(db, b.idempotencyKey, body);
      return { status: 201, body, repetida: false };
    });
  }
}
