// Pedidos (creación, consulta, transiciones) y pagos. Reglas: docs/decisiones.md (B1, B2, B4, C1–C3, C7).
import Decimal from 'decimal.js';
import {
  IdempotencyStore,
  claveIdempotencia,
  conflict,
  forbidden,
  hashCuerpo,
  notFound,
  pageOf,
  todayBogota,
  unprocessable,
  withTransaction,
  type AuthUser,
  type DbPool,
  type ProblemFieldError,
} from '@empresa/shared';
import type { CatalogoPort, Snapshot } from '../clients/catalogo.client';
import type { IdentidadPort } from '../clients/identidad.client';
import type { InventariosPort } from '../clients/inventarios.client';
import type { DevolucionesRepository } from '../repositories/devoluciones.repo';
import type { PedidoRow, PedidosRepository } from '../repositories/pedidos.repo';
import type { EstadoPedido, PagoCreate, PedidoCreate, PedidosQuery } from '../schemas';
import { exigirSede, sedeDeListado, sedePropia } from './alcance';
import { claveDespacho, type SagaService } from './saga.service';

/** Una sola línea por producto (PK del detalle): se suman las cantidades repetidas. */
export function fusionarItems(items: { id_producto: number; cantidad: number }[]) {
  const m = new Map<number, number>();
  for (const i of items) m.set(i.id_producto, (m.get(i.id_producto) ?? 0) + i.cantidad);
  return [...m]
    .map(([id_producto, cantidad]) => ({ id_producto, cantidad }))
    .sort((a, b) => a.id_producto - b.id_producto);
}

/** Transiciones permitidas por la máquina de estados del pedido (despachar va por la saga). */
const TRANSICIONES: Record<
  'confirmar' | 'entregar' | 'anular',
  { desde: EstadoPedido[]; hacia: EstadoPedido }
> = {
  confirmar: { desde: ['PENDIENTE'], hacia: 'CONFIRMADO' },
  entregar: { desde: ['DESPACHADO'], hacia: 'ENTREGADO' },
  anular: { desde: ['PENDIENTE', 'CONFIRMADO'], hacia: 'ANULADO' },
};

export class PedidosService {
  private readonly idem = new IdempotencyStore();

  constructor(
    private readonly pool: DbPool,
    private readonly repo: PedidosRepository,
    private readonly devoluciones: DevolucionesRepository,
    readonly catalogo: CatalogoPort,
    private readonly inventarios: InventariosPort,
    private readonly identidad: IdentidadPort,
    private readonly saga: SagaService,
  ) {}

  enriquecer(p: PedidoRow, s: Snapshot) {
    const a = s.almacenes.get(p.id_almacen);
    const c = s.clientes.get(p.id_cliente);
    return {
      ...p,
      cliente: c?.nombre_completo ?? null,
      documento_cliente: c ? `${c.tipo_documento} ${c.num_documento}` : null,
      almacen: a?.nombre ?? null,
      sede: s.almacenes.size
        ? ([...s.almacenes.values()].find((x) => x.id_sede === p.id_sede)?.sede ?? null)
        : null,
    };
  }

  async listar(user: AuthUser, f: PedidosQuery, requestId?: string) {
    const idSede = sedeDeListado(user, f.id_sede);
    const s = await this.catalogo.snapshot(requestId);
    let id: number | undefined;
    let clientes: number[] | undefined;
    if (f.q) {
      const q = f.q.toLowerCase().replace(/^#/, '');
      if (/^\d+$/.test(q)) id = Number(q);
      clientes = [...s.clientes.values()]
        .filter((c) => c.nombre_completo.toLowerCase().includes(q) || c.num_documento.includes(q))
        .map((c) => c.id_cliente);
    }
    const { rows, total } = await this.repo.list({ ...f, id_sede: idSede, id, clientes });
    return pageOf(
      rows.map((p) => this.enriquecer(p, s)),
      total,
      f,
    );
  }

  async detalle(user: AuthUser, idSede: number, idPedido: number, requestId?: string) {
    exigirSede(user, idSede);
    const [s, p] = await Promise.all([this.catalogo.snapshot(requestId), this.repo.find(idSede, idPedido)]);
    if (!p) throw notFound('El pedido no existe.');
    const [lineas, pagos, devs, despacho, empleados] = await Promise.all([
      this.repo.lineas(idSede, idPedido),
      this.repo.pagos(idSede, idPedido),
      this.devoluciones.delPedido(idSede, idPedido),
      this.saga.pendiente(claveDespacho(idSede, idPedido)),
      this.identidad.empleados([p.id_empleado], requestId),
    ]);
    const lineasDev = await this.devoluciones.lineasDe(devs.map((d) => d.id_devolucion));
    const prod = (id: number) => s.productos.get(id);
    return {
      ...this.enriquecer(p, s),
      vendedor: empleados.get(p.id_empleado)?.nombre_completo ?? null,
      lineas: lineas.map((l) => ({
        ...l,
        sku: prod(l.id_producto)?.sku ?? null,
        producto: prod(l.id_producto)?.nombre ?? null,
      })),
      pagos,
      devoluciones: devs.map((d) => ({
        ...d,
        lineas: (lineasDev.get(d.id_devolucion) ?? []).map((l) => ({
          ...l,
          sku: prod(l.id_producto)?.sku ?? null,
          producto: prod(l.id_producto)?.nombre ?? null,
        })),
      })),
      despacho_pendiente: despacho ? { desde: despacho.creado, intentos: despacho.intentos } : null,
    };
  }

  /** Existencias y precio de lista de varios productos en un almacén (asistente de pedido). */
  async disponibilidad(user: AuthUser, idAlmacen: number, ids: number[], requestId?: string) {
    const s = await this.catalogo.snapshot(requestId);
    const a = s.almacenes.get(idAlmacen);
    if (!a) throw notFound('El almacén no existe.');
    exigirSede(user, a.id_sede);
    const r = await this.inventarios.existencias(idAlmacen, ids, requestId);
    return {
      id_almacen: idAlmacen,
      id_sede: a.id_sede,
      productos: r.existencias.map((e) => {
        const p = s.productos.get(e.id_producto);
        return {
          id_producto: e.id_producto,
          sku: p?.sku ?? null,
          producto: p?.nombre ?? null,
          precio_lista: p?.precio_lista ?? null,
          estado: p?.estado ?? null,
          existencia_actual: e.existencia_actual,
        };
      }),
    };
  }

  async crear(user: AuthUser, b: PedidoCreate, idemHeader?: string, requestId?: string) {
    const items = fusionarItems(b.items);
    const propia = sedePropia(user);
    if (propia !== null && b.id_sede !== undefined && b.id_sede !== propia)
      throw forbidden('Solo puede crear pedidos de su sede.');

    // Validaciones contra catálogo con datos frescos (alguien pudo inactivar algo hace segundos).
    this.catalogo.invalidate();
    const s = await this.catalogo.snapshot(requestId);
    const errores: ProblemFieldError[] = [];
    const a = s.almacenes.get(b.id_almacen);
    const idSede = propia ?? b.id_sede ?? a?.id_sede;
    if (!a) errores.push({ campo: 'id_almacen', mensaje: 'El almacén no existe' });
    else if (a.estado !== 'ACTIVO')
      errores.push({ campo: 'id_almacen', mensaje: 'El almacén está INACTIVO' });
    else if (a.tipo_almacen === 'DEVOLUCIONES')
      errores.push({ campo: 'id_almacen', mensaje: 'No se vende desde un almacén de devoluciones' });
    else if (a.id_sede !== idSede)
      errores.push({ campo: 'id_almacen', mensaje: `El almacén no pertenece a la sede ${idSede}` });
    const c = s.clientes.get(b.id_cliente);
    if (!c) errores.push({ campo: 'id_cliente', mensaje: 'El cliente no existe' });
    else if (c.estado !== 'ACTIVO')
      errores.push({ campo: 'id_cliente', mensaje: 'El cliente está INACTIVO' });
    for (const i of items) {
      const p = s.productos.get(i.id_producto);
      if (!p)
        errores.push({ campo: `items.${i.id_producto}`, mensaje: `El producto ${i.id_producto} no existe` });
      else if (p.estado !== 'ACTIVO')
        errores.push({
          campo: `items.${i.id_producto}`,
          mensaje: `${p.sku} está INACTIVO: no se puede vender`,
        });
    }
    if (errores.length) throw unprocessable('Revise el cliente, el almacén y los productos.', errores);

    // Stock: se verifica al crear y otra vez al despachar; no hay reservas (B4).
    const ex = await this.inventarios.existencias(
      b.id_almacen,
      items.map((i) => i.id_producto),
      requestId,
    );
    const disp = new Map(ex.existencias.map((e) => [e.id_producto, e.existencia_actual]));
    const faltantes = items
      .filter((i) => (disp.get(i.id_producto) ?? 0) < i.cantidad)
      .map((i) => ({
        id_producto: i.id_producto,
        sku: s.productos.get(i.id_producto)!.sku,
        producto: s.productos.get(i.id_producto)!.nombre,
        disponible: disp.get(i.id_producto) ?? 0,
        solicitado: i.cantidad,
      }));
    if (faltantes.length) {
      const f = faltantes[0]!;
      throw conflict(
        `Stock insuficiente para ${f.sku} (${f.producto}): disponible ${f.disponible}, solicitado ${f.solicitado}` +
          (faltantes.length > 1 ? ` y ${faltantes.length - 1} producto(s) más.` : '.'),
        { faltantes },
      );
    }

    // Precio histórico: se copia el precio de lista vigente al detalle y no se recalcula después.
    const lineas = items.map((i) => ({
      ...i,
      precio_unitario: s.productos.get(i.id_producto)!.precio_lista,
    }));
    const cuerpo = { id_sede: idSede, id_almacen: b.id_almacen, id_cliente: b.id_cliente, items };
    const hoy = todayBogota();
    const r = await withTransaction(this.pool, async (db) => {
      let clave: string | undefined;
      if (idemHeader) {
        const ini = await this.idem.iniciar(
          db,
          claveIdempotencia('POST /pedidos', user.idUsuario, idemHeader),
          'POST /v1/pedidos',
          hashCuerpo(cuerpo),
        );
        if (ini.tipo === 'repetida')
          return {
            status: ini.status,
            ref: ini.body as { id_sede: number; id_pedido: number },
            repetida: true,
          };
        clave = ini.clave;
      }
      const idPedido = await this.repo.insert(
        db,
        {
          id_sede: idSede!,
          id_almacen: b.id_almacen,
          id_cliente: b.id_cliente,
          id_empleado: user.idEmpleado,
          fecha_pedido: hoy,
        },
        lineas,
      );
      const ref = { id_sede: idSede!, id_pedido: idPedido };
      if (clave) await this.idem.terminar(db, clave, 201, ref);
      return { status: 201, ref, repetida: false };
    });
    return {
      status: r.status,
      body: await this.detalle(user, r.ref.id_sede, r.ref.id_pedido, requestId),
      repetida: r.repetida,
    };
  }

  /** confirmar (PENDIENTE→CONFIRMADO), entregar (DESPACHADO→ENTREGADO), anular (PENDIENTE|CONFIRMADO→ANULADO). */
  async transicion(
    user: AuthUser,
    accion: 'confirmar' | 'entregar' | 'anular',
    idSede: number,
    idPedido: number,
    requestId?: string,
  ) {
    exigirSede(user, idSede, 'operar');
    const t = TRANSICIONES[accion];
    await withTransaction(this.pool, async (db) => {
      const p = await this.repo.lock(db, idSede, idPedido);
      if (!p) throw notFound('El pedido no existe.');
      if (!t.desde.includes(p.estado))
        throw conflict(
          `El pedido está ${p.estado}: no se puede ${accion} (se requiere ${t.desde.join(' o ')}).`,
        );
      if (accion === 'anular') {
        const sumas = await this.repo.sumasPagos(db, idSede, idPedido);
        if (new Decimal(sumas.confirmado).gt(0))
          throw conflict('El pedido tiene pagos CONFIRMADO: no se puede anular.');
        if (await this.saga.pendiente(claveDespacho(idSede, idPedido), db))
          throw conflict('Hay un despacho de este pedido en proceso con inventarios: no se puede anular.');
      }
      await this.repo.setEstado(db, idSede, idPedido, t.hacia);
    });
    return this.detalle(user, idSede, idPedido, requestId);
  }

  /** CONFIRMADO → DESPACHADO con SALIDA de inventario (saga). Si inventarios rechaza, el pedido no cambia. */
  async despachar(user: AuthUser, idSede: number, idPedido: number, requestId?: string) {
    exigirSede(user, idSede, 'operar');
    const evento = await withTransaction(this.pool, async (db) => {
      const p = await this.repo.lock(db, idSede, idPedido);
      if (!p) throw notFound('El pedido no existe.');
      if (p.estado !== 'CONFIRMADO')
        throw conflict(`El pedido está ${p.estado}: solo se despacha un pedido CONFIRMADO.`);
      const lineas = await this.repo.lineas(idSede, idPedido, db);
      return this.saga.registrar(db, 'despachar', claveDespacho(idSede, idPedido), `${idSede}:${idPedido}`, {
        id_sede: idSede,
        id_pedido: idPedido,
        id_usuario: user.idUsuario,
        movimiento: {
          tipo: 'SALIDA',
          items: lineas.map((l) => ({
            id_almacen: p.id_almacen,
            id_producto: l.id_producto,
            cantidad: l.cantidad,
          })),
          referencia: `pedido:${idSede}:${idPedido}:despacho`,
        },
      });
    });
    await this.saga.ejecutar(evento, requestId);
    return this.detalle(user, idSede, idPedido, requestId);
  }

  // ---------- pagos ----------

  /** Registra un pago PENDIENTE. Σ CONFIRMADO + Σ PENDIENTE + nuevo ≤ total (C3). */
  async registrarPago(user: AuthUser, idSede: number, idPedido: number, b: PagoCreate, idemHeader?: string) {
    exigirSede(user, idSede, 'operar');
    const valor = new Decimal(b.valor);
    if (valor.lte(0))
      throw unprocessable('El valor debe ser mayor que 0.', [{ campo: 'valor', mensaje: 'Debe ser > 0' }]);
    const r = await withTransaction(this.pool, async (db) => {
      let clave: string | undefined;
      if (idemHeader) {
        const ini = await this.idem.iniciar(
          db,
          claveIdempotencia(`POST /pedidos/${idSede}/${idPedido}/pagos`, user.idUsuario, idemHeader),
          'POST /v1/pedidos/:idSede/:idPedido/pagos',
          hashCuerpo({ valor: valor.toFixed(2), medio_pago: b.medio_pago }),
        );
        if (ini.tipo === 'repetida') return { status: ini.status, body: ini.body, repetida: true };
        clave = ini.clave;
      }
      const p = await this.repo.lock(db, idSede, idPedido);
      if (!p) throw notFound('El pedido no existe.');
      if (p.estado === 'ANULADO') throw conflict('El pedido está ANULADO: no admite pagos.');
      const sumas = await this.repo.sumasPagos(db, idSede, idPedido);
      const disponible = new Decimal(p.total_registrado).minus(sumas.confirmado).minus(sumas.pendiente);
      if (valor.gt(disponible))
        throw conflict(
          `El pago supera el saldo del pedido: total ${p.total_registrado}, confirmado ${sumas.confirmado}, ` +
            `pendiente por confirmar ${sumas.pendiente}; máximo admitido ${Decimal.max(disponible, 0).toFixed(2)}.`,
          { maximo: Decimal.max(disponible, 0).toFixed(2) },
        );
      const pago = await this.repo.insertPago(db, {
        id_sede: idSede,
        id_pedido: idPedido,
        fecha_pago: todayBogota(),
        valor: valor.toFixed(2),
        medio_pago: b.medio_pago,
      });
      if (clave) await this.idem.terminar(db, clave, 201, pago);
      return { status: 201, body: pago, repetida: false };
    });
    return r;
  }

  /** PENDIENTE → CONFIRMADO (con el pedido bloqueado: Σ CONFIRMADO + este ≤ total) o → RECHAZADO. */
  async resolverPago(user: AuthUser, accion: 'confirmar' | 'rechazar', idSede: number, idPago: number) {
    exigirSede(user, idSede, 'operar');
    return withTransaction(this.pool, async (db) => {
      // Orden de bloqueo: primero el pedido y luego el pago (igual que al registrar).
      const previo = await db.query<{ id_pedido: number }>(
        'SELECT id_pedido FROM pagos WHERE id_sede = $1 AND id_pago = $2',
        [idSede, idPago],
      );
      if (!previo.rows[0]) throw notFound('El pago no existe.');
      const p = await this.repo.lock(db, idSede, previo.rows[0].id_pedido);
      const pago = await this.repo.lockPago(db, idSede, idPago);
      if (!p || !pago) throw notFound('El pago no existe.');
      if (pago.estado !== 'PENDIENTE') throw conflict(`El pago ya está ${pago.estado}.`);
      if (accion === 'confirmar') {
        if (p.estado === 'ANULADO') throw conflict('El pedido está ANULADO: no se pueden confirmar pagos.');
        const sumas = await this.repo.sumasPagos(db, idSede, pago.id_pedido);
        const nuevo = new Decimal(sumas.confirmado).plus(pago.valor);
        if (nuevo.gt(p.total_registrado))
          throw conflict(
            `Confirmar este pago dejaría el pedido sobrepagado: total ${p.total_registrado}, ya confirmado ${sumas.confirmado}.`,
          );
      }
      return this.repo.setEstadoPago(db, idSede, idPago, accion === 'confirmar' ? 'CONFIRMADO' : 'RECHAZADO');
    });
  }
}
