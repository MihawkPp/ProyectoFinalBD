// Devoluciones: SOLICITADA → APROBADA | RECHAZADA, solo sobre pedidos ENTREGADO.
// La cantidad se valida contra lo vendido acumulando las devoluciones SOLICITADA + APROBADA previas del mismo
// pedido y producto. Al aprobar, ENTRADA a inventarios (saga): NUEVO vuelve al almacén del pedido;
// AVERIADO/INCOMPLETO van al almacén de tipo DEVOLUCIONES (se busca por tipo en catálogo, no por id).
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
  type AuthUser,
  type DbPool,
  type ProblemFieldError,
} from '@empresa/shared';
import type { CatalogoPort } from '../clients/catalogo.client';
import type { DevolucionesRepository, DevolucionRow } from '../repositories/devoluciones.repo';
import type { PedidosRepository } from '../repositories/pedidos.repo';
import type { Condicion, DevolucionCreate, DevolucionesQuery } from '../schemas';
import { exigirSede, sedeDeListado } from './alcance';
import { claveAprobacion, type SagaService } from './saga.service';

/** Una línea por producto (PK del detalle). El mismo producto con dos condiciones distintas no cabe. */
export function fusionarDevolucion(items: DevolucionCreate['items']) {
  const m = new Map<number, { id_producto: number; cantidad: number; condicion_producto: Condicion }>();
  const errores: ProblemFieldError[] = [];
  for (const i of items) {
    const prev = m.get(i.id_producto);
    if (!prev) m.set(i.id_producto, { ...i });
    else if (prev.condicion_producto !== i.condicion_producto)
      errores.push({
        campo: `items.${i.id_producto}`,
        mensaje: 'El mismo producto con dos condiciones: regístrelas en devoluciones separadas',
      });
    else prev.cantidad += i.cantidad;
  }
  if (errores.length) throw unprocessable('Hay productos repetidos con condiciones distintas.', errores);
  return [...m.values()].sort((a, b) => a.id_producto - b.id_producto);
}

export class DevolucionesService {
  private readonly idem = new IdempotencyStore();

  constructor(
    private readonly pool: DbPool,
    private readonly repo: DevolucionesRepository,
    private readonly pedidos: PedidosRepository,
    private readonly catalogo: CatalogoPort,
    private readonly saga: SagaService,
  ) {}

  private async conNombres(rows: DevolucionRow[], requestId?: string) {
    const s = await this.catalogo.snapshot(requestId);
    const sedes = new Map([...s.almacenes.values()].map((a) => [a.id_sede, a.sede]));
    const lineas = await this.repo.lineasDe(rows.map((r) => r.id_devolucion));
    return rows.map((d) => ({
      ...d,
      sede: sedes.get(d.id_sede) ?? null,
      lineas: (lineas.get(d.id_devolucion) ?? []).map((l) => ({
        ...l,
        sku: s.productos.get(l.id_producto)?.sku ?? null,
        producto: s.productos.get(l.id_producto)?.nombre ?? null,
      })),
    }));
  }

  async listar(user: AuthUser, f: DevolucionesQuery, requestId?: string) {
    const idSede = sedeDeListado(user, f.id_sede);
    const { rows, total } = await this.repo.list({ ...f, id_sede: idSede });
    return pageOf(await this.conNombres(rows, requestId), total, f);
  }

  async detalle(user: AuthUser, id: number, requestId?: string) {
    const d = await this.repo.find(id);
    if (!d) throw notFound('La devolución no existe.');
    exigirSede(user, d.id_sede);
    const [r] = await this.conNombres([d], requestId);
    const pendiente = await this.saga.pendiente(claveAprobacion(id));
    return {
      ...r!,
      aprobacion_pendiente: pendiente ? { desde: pendiente.creado, intentos: pendiente.intentos } : null,
    };
  }

  async crear(
    user: AuthUser,
    idSede: number,
    idPedido: number,
    b: DevolucionCreate,
    idemHeader?: string,
    requestId?: string,
  ) {
    exigirSede(user, idSede, 'operar');
    const items = fusionarDevolucion(b.items);
    this.catalogo.invalidate();
    const s = await this.catalogo.snapshot(requestId);
    const r = await withTransaction(this.pool, async (db) => {
      let clave: string | undefined;
      if (idemHeader) {
        const ini = await this.idem.iniciar(
          db,
          claveIdempotencia(`POST /pedidos/${idSede}/${idPedido}/devoluciones`, user.idUsuario, idemHeader),
          'POST /v1/pedidos/:idSede/:idPedido/devoluciones',
          hashCuerpo({
            motivo: b.motivo,
            items: items.map((i) => [i.id_producto, i.cantidad, i.condicion_producto]),
          }),
        );
        if (ini.tipo === 'repetida')
          return {
            status: ini.status,
            id: (ini.body as { id_devolucion: number }).id_devolucion,
            repetida: true,
          };
        clave = ini.clave;
      }
      // El pedido bloqueado serializa devoluciones concurrentes del mismo pedido (acumulado correcto).
      const p = await this.pedidos.lock(db, idSede, idPedido);
      if (!p) throw notFound('El pedido no existe.');
      if (p.estado !== 'ENTREGADO')
        throw conflict(`El pedido está ${p.estado}: solo se devuelven productos de pedidos ENTREGADO.`);
      const lineas = new Map(
        (await this.pedidos.lineas(idSede, idPedido, db)).map((l) => [l.id_producto, l]),
      );
      const errores: ProblemFieldError[] = [];
      for (const i of items) {
        const l = lineas.get(i.id_producto);
        const prod = s.productos.get(i.id_producto);
        if (!l)
          errores.push({ campo: `items.${i.id_producto}`, mensaje: 'El producto no está en el pedido' });
        else if (i.cantidad > l.cantidad - l.devuelto)
          errores.push({
            campo: `items.${i.id_producto}`,
            mensaje: `Vendido ${l.cantidad}, ya en devoluciones ${l.devuelto}: máximo ${l.cantidad - l.devuelto}`,
          });
        else if (prod && prod.estado !== 'ACTIVO')
          errores.push({ campo: `items.${i.id_producto}`, mensaje: `${prod.sku} está INACTIVO` });
      }
      if (errores.length) throw unprocessable('Revise las cantidades a devolver.', errores);
      const id = await this.repo.insert(
        db,
        { id_sede: idSede, id_pedido: idPedido, fecha_solicitud: todayBogota(), motivo: b.motivo },
        items,
      );
      if (clave) await this.idem.terminar(db, clave, 201, { id_devolucion: id });
      return { status: 201, id, repetida: false };
    });
    return { status: r.status, body: await this.detalle(user, r.id, requestId), repetida: r.repetida };
  }

  async aprobar(user: AuthUser, id: number, requestId?: string) {
    this.catalogo.invalidate();
    const s = await this.catalogo.snapshot(requestId);
    const evento = await withTransaction(this.pool, async (db) => {
      const d = await this.repo.lock(db, id);
      if (!d) throw notFound('La devolución no existe.');
      exigirSede(user, d.id_sede, 'operar');
      if (d.estado !== 'SOLICITADA') throw conflict(`La devolución ya está ${d.estado}.`);
      const p = await this.pedidos.lock(db, d.id_sede, d.id_pedido);
      const lineas = await this.repo.lineas(id, db);
      const averiadas = lineas.some((l) => l.condicion_producto !== 'NUEVO');
      const almDev = [...s.almacenes.values()]
        .filter((a) => a.tipo_almacen === 'DEVOLUCIONES' && a.estado === 'ACTIVO')
        .sort((a, b) => a.id_almacen - b.id_almacen)[0];
      if (averiadas && !almDev)
        throw unprocessable(
          'No hay un almacén ACTIVO de tipo DEVOLUCIONES en catálogo para recibir lo averiado.',
        );
      return this.saga.registrar(db, 'aprobar', claveAprobacion(id), `${id}`, {
        id_sede: d.id_sede,
        id_pedido: d.id_pedido,
        id_devolucion: id,
        id_usuario: user.idUsuario,
        movimiento: {
          tipo: 'ENTRADA',
          items: lineas.map((l) => ({
            id_almacen: l.condicion_producto === 'NUEVO' ? p!.id_almacen : almDev!.id_almacen,
            id_producto: l.id_producto,
            cantidad: l.cantidad,
          })),
          referencia: `devolucion:${id}:aprobacion`,
        },
      });
    });
    await this.saga.ejecutar(evento, requestId);
    return this.detalle(user, id, requestId);
  }

  async rechazar(user: AuthUser, id: number, requestId?: string) {
    await withTransaction(this.pool, async (db) => {
      const d = await this.repo.lock(db, id);
      if (!d) throw notFound('La devolución no existe.');
      exigirSede(user, d.id_sede, 'operar');
      if (d.estado !== 'SOLICITADA') throw conflict(`La devolución ya está ${d.estado}.`);
      if (await this.saga.pendiente(claveAprobacion(id), db))
        throw conflict(
          'Hay una aprobación de esta devolución en proceso con inventarios: no se puede rechazar.',
        );
      await this.repo.setEstado(db, id, 'RECHAZADA');
    });
    return this.detalle(user, id, requestId);
  }
}
