// Ejecutor de herramientas: AQUÍ vive la autorización del asistente (nunca en el prompt).
// Orden de controles en cada herramienta:
//  1. parámetros con zod .strict() (el modelo puede ser manipulado: nada se toma tal cual);
//  2. puede(rol, dominio, 'leer'); si no, resultado genérico SIN llamar al servicio;
//  3. alcance de sede (sedeDeAlcance): una sede o un almacén ajenos se DENIEGAN, nunca se sustituyen en silencio;
//  4. llamada a /v1 del servicio dueño con el JWT del usuario (el servicio vuelve a aplicar su RBAC y su sede);
//  5. segunda barrera: se descartan (y se alertan) filas fuera del alcance aunque el servicio las devuelva;
//  6. lista blanca de campos, ≤ 20 filas, ≤ 200 caracteres por campo.
// 401, 403 y 404 producen el mismo resultado; 401 además corta la respuesta con `sesion_expirada`.
import { z } from 'zod';
import { puede, sedeDeAlcance, type AuthUser, type Dominio } from '@empresa/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Servicio } from '../config';
import type { LlamadaServicio, ServiciosPort } from '../clients/servicios.client';
import { ErrorServicio, type AlmacenCat, type CatalogoCache, type SedeCat } from '../clients/catalogo.cache';
import { NOMBRES_HERRAMIENTAS, type NombreHerramienta } from './definiciones';
import {
  NO_DISPONIBLE,
  SIN_ACCESO,
  TIEMPO_AGOTADO,
  comoLista,
  comoObjeto,
  listado,
  normalizar,
  parametroInvalido,
  proyectar,
  registro,
  sublista,
  type Campo,
  type ResultadoOk,
} from './formato';

export interface ContextoEjecucion {
  user: AuthUser;
  /** JWT del usuario: se reenvía tal cual a los servicios. */
  token: string;
  requestId: string;
  signal: AbortSignal;
  log: FastifyBaseLogger;
}

export type EstadoResultado = 'ok' | 'sin_acceso' | 'no_disponible' | 'parametro_invalido' | 'desconocida';

export interface ResultadoHerramienta {
  /** Contenido del tool_result (JSON). */
  contenido: string;
  estado: EstadoResultado;
  filas: number;
  descartadas: number;
  /** El servicio respondió 401: el token venció a mitad de la respuesta. */
  sesionExpirada?: boolean;
  /** Parámetros ya validados (para el log; nunca filas). */
  parametros?: Record<string, unknown>;
}

class Denegado extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = 'Denegado';
  }
}
class ParametroInvalido extends Error {
  constructor(readonly mensaje: string) {
    super(mensaje);
    this.name = 'ParametroInvalido';
  }
}

// ---------- parámetros (zod estricto) ----------
const texto = z.string().trim().min(1).max(60);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sede = texto;

const P = {
  buscar_productos: z
    .object({
      texto: texto.optional(),
      categoria: texto.optional(),
      estado: z.enum(['ACTIVO', 'INACTIVO']).optional(),
    })
    .strict(),
  consultar_existencias: z
    .object({
      modo: z.enum(['detalle', 'resumen']).optional(),
      producto: texto.optional(),
      sede: sede.optional(),
      almacen: texto.optional(),
      alerta: z.enum(['bajo_minimo', 'agotado']).optional(),
    })
    .strict(),
  consultar_transferencias: z
    .object({
      numero: z
        .string()
        .regex(/^#?\d{1,9}$/)
        .optional(),
      en_transito: z.boolean().optional(),
      estado: z.enum(['SOLICITADA', 'DESPACHADA', 'RECIBIDA', 'CANCELADA']).optional(),
      sede_origen: sede.optional(),
      sede_destino: sede.optional(),
      desde: fecha.optional(),
      hasta: fecha.optional(),
    })
    .strict(),
  consultar_ordenes_compra: z
    .object({
      numero: z
        .string()
        .regex(/^(OC-?)?\d{1,9}$/i)
        .optional(),
      modo: z.enum(['ordenes', 'pendientes']).optional(),
      estado: z.enum(['EMITIDA', 'PARCIAL', 'RECIBIDA', 'CANCELADA', 'ABIERTAS']).optional(),
      vencidas: z.boolean().optional(),
      proveedor: texto.optional(),
      almacen_destino: texto.optional(),
      producto: texto.optional(),
      desde: fecha.optional(),
      hasta: fecha.optional(),
    })
    .strict(),
  consultar_pedidos: z
    .object({
      numero: z
        .string()
        .regex(/^(PV-?)?\d{1,5}-\d{1,15}$/i)
        .optional(),
      sede: sede.optional(),
      almacen: texto.optional(),
      estado: z.enum(['PENDIENTE', 'CONFIRMADO', 'DESPACHADO', 'ENTREGADO', 'ANULADO']).optional(),
      abiertos: z.boolean().optional(),
      con_saldo: z.boolean().optional(),
      desde: fecha.optional(),
      hasta: fecha.optional(),
    })
    .strict(),
} satisfies Record<NombreHerramienta, z.ZodType>;

// ---------- listas blancas de campos ----------
const PRODUCTO: Record<string, Campo> = {
  sku: 'sku',
  nombre: 'nombre',
  categoria: 'categoria',
  unidad_medida: 'unidad_medida',
  precio_lista: 'precio_lista',
  estado: 'estado',
};
const EXISTENCIA: Record<string, Campo> = {
  sede: 'sede',
  almacen: 'almacen',
  sku: 'sku',
  producto: 'producto',
  categoria: 'categoria',
  existencia_actual: 'existencia_actual',
  stock_minimo: 'stock_minimo',
  nivel: 'nivel',
  estado_producto: 'estado_producto',
  fecha_actualizacion: 'fecha_actualizacion',
};
const RESUMEN: Record<string, Campo> = {
  sede: 'sede',
  registros: 'registros',
  unidades: 'unidades',
  agotados: 'agotados',
  bajo_minimo: 'bajo_minimo',
};
const TRANSFERENCIA: Record<string, Campo> = {
  numero: (f) => `#${String(f.id_transferencia)}`,
  estado: 'estado',
  almacen_origen: 'almacen_origen',
  sede_origen: 'sede_origen',
  almacen_destino: 'almacen_destino',
  sede_destino: 'sede_destino',
  fecha_solicitud: 'fecha_solicitud',
  fecha_despacho: 'fecha_despacho',
  fecha_recepcion: 'fecha_recepcion',
  lineas: 'lineas',
  unidades_enviadas: 'unidades_enviadas',
  unidades_recibidas: 'unidades_recibidas',
  con_diferencias: 'con_diferencias',
};
const LINEA_TRANSFERENCIA: Record<string, Campo> = {
  sku: 'sku',
  producto: 'producto',
  cantidad_enviada: 'cantidad_enviada',
  cantidad_recibida: 'cantidad_recibida',
  diferencia: 'diferencia',
};
const EN_TRANSITO: Record<string, Campo> = {
  numero: (f) => `#${String(f.id_transferencia)}`,
  almacen_origen: 'almacen_origen',
  sede_origen: 'sede_origen',
  almacen_destino: 'almacen_destino',
  sede_destino: 'sede_destino',
  fecha_despacho: 'fecha_despacho',
  sku: 'sku',
  producto: 'producto',
  cantidad_enviada: 'cantidad_enviada',
  dias_hoy: 'dias_hoy',
  dias_corte: 'dias_corte',
};
const ORDEN: Record<string, Campo> = {
  numero: (f) => `OC-${String(f.id_orden_compra)}`,
  estado: 'estado',
  proveedor: 'proveedor',
  almacen_destino: 'almacen_destino',
  sede_destino: 'sede_destino',
  fecha_orden: 'fecha_orden',
  fecha_estimada: 'fecha_estimada',
  vencida: 'vencida',
  total: 'total',
  unidades_solicitadas: 'unidades_solicitadas',
  unidades_recibidas: 'unidades_recibidas',
  progreso_pct: 'progreso',
  recepciones: 'recepciones',
};
const LINEA_ORDEN: Record<string, Campo> = {
  sku: 'sku',
  producto: 'producto',
  cantidad_solicitada: 'cantidad_solicitada',
  costo_unitario: 'costo_unitario',
  subtotal: 'subtotal',
  cantidad_recibida: 'cantidad_recibida',
  cantidad_pendiente: 'cantidad_pendiente',
};
const RECEPCION: Record<string, Campo> = {
  fecha_recepcion: 'fecha_recepcion',
  estado: 'estado',
  unidades: 'unidades',
};
const PENDIENTE: Record<string, Campo> = {
  orden: (f) => `OC-${String(f.id_orden_compra)}`,
  estado_orden: 'estado_orden',
  sku: 'sku',
  producto: 'producto',
  proveedor: 'proveedor',
  almacen_destino: 'almacen_destino',
  fecha_estimada: 'fecha_estimada',
  vencida: 'vencida',
  cantidad_solicitada: 'cantidad_solicitada',
  cantidad_recibida: 'cantidad_recibida',
  cantidad_pendiente: 'cantidad_pendiente',
};
const PEDIDO: Record<string, Campo> = {
  numero: (f) => `PV-${String(f.id_sede)}-${String(f.id_pedido)}`,
  sede: 'sede',
  almacen: 'almacen',
  fecha_pedido: 'fecha_pedido',
  estado: 'estado',
  total: 'total',
  pagado: 'pagado',
  pagos_por_confirmar: 'pagos_pendientes',
  saldo: 'saldo',
  lineas: 'lineas',
  unidades: 'unidades',
};
const LINEA_PEDIDO: Record<string, Campo> = {
  sku: 'sku',
  producto: 'producto',
  cantidad: 'cantidad',
  precio_unitario: 'precio_unitario',
  subtotal: 'subtotal',
  devuelto: 'devuelto',
};
const PAGO: Record<string, Campo> = {
  fecha_pago: 'fecha_pago',
  valor: 'valor',
  medio_pago: 'medio_pago',
  estado: 'estado',
};
const DEVOLUCION: Record<string, Campo> = {
  numero: (f) => `DEV-${String(f.id_devolucion)}`,
  fecha_solicitud: 'fecha_solicitud',
  estado: 'estado',
};

const qs = (o: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined) p.set(k, String(v));
  return p.toString();
};
const entero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);

interface Pagina {
  filas: Record<string, unknown>[];
  total: number;
}

export class EjecutorHerramientas {
  constructor(
    private readonly servicios: ServiciosPort,
    private readonly catalogo: CatalogoCache,
    private readonly timeoutMs: number,
  ) {}

  async ejecutar(nombre: string, input: unknown, ctx: ContextoEjecucion): Promise<ResultadoHerramienta> {
    if (!(NOMBRES_HERRAMIENTAS as readonly string[]).includes(nombre))
      return {
        contenido: JSON.stringify({ estado: 'herramienta_desconocida' }),
        estado: 'desconocida',
        filas: 0,
        descartadas: 0,
      };
    const h = nombre as NombreHerramienta;
    const parsed = P[h].safeParse(input ?? {});
    if (!parsed.success) {
      const campos = [...new Set(parsed.error.issues.map((i) => i.path.join('.') || 'parámetros'))];
      return {
        contenido: parametroInvalido(`Parámetros no válidos: ${campos.join(', ')}.`),
        estado: 'parametro_invalido',
        filas: 0,
        descartadas: 0,
      };
    }
    const parametros = parsed.data as Record<string, unknown>;
    const descartes = { n: 0 };
    try {
      const r = await this.despachar(h, parametros, ctx, descartes);
      return { ...r, estado: 'ok', descartadas: descartes.n, parametros };
    } catch (e) {
      const base = { filas: 0, descartadas: descartes.n, parametros };
      if (e instanceof Denegado) return { ...base, contenido: SIN_ACCESO, estado: 'sin_acceso' };
      if (e instanceof ParametroInvalido)
        return { ...base, contenido: parametroInvalido(e.mensaje), estado: 'parametro_invalido' };
      if (e instanceof ErrorServicio) {
        if (e.status === 401)
          return { ...base, contenido: SIN_ACCESO, estado: 'sin_acceso', sesionExpirada: true };
        if (e.status === 403 || e.status === 404)
          return { ...base, contenido: SIN_ACCESO, estado: 'sin_acceso' };
        if (e.status === 400 || e.status === 422)
          return {
            ...base,
            contenido: parametroInvalido('Los filtros de la consulta no son válidos.'),
            estado: 'parametro_invalido',
          };
        if (e.status === -1) return { ...base, contenido: TIEMPO_AGOTADO, estado: 'no_disponible' };
        return { ...base, contenido: NO_DISPONIBLE, estado: 'no_disponible' };
      }
      ctx.log.error(
        { herramienta: h, err: { message: (e as Error)?.message } },
        'fallo inesperado en herramienta',
      );
      return { ...base, contenido: NO_DISPONIBLE, estado: 'no_disponible' };
    }
  }

  private despachar(
    h: NombreHerramienta,
    p: Record<string, unknown>,
    ctx: ContextoEjecucion,
    descartes: { n: number },
  ): Promise<ResultadoOk> {
    switch (h) {
      case 'buscar_productos':
        return this.productos(p as z.infer<(typeof P)['buscar_productos']>, ctx);
      case 'consultar_existencias':
        return this.existencias(p as z.infer<(typeof P)['consultar_existencias']>, ctx, descartes);
      case 'consultar_transferencias':
        return this.transferencias(p as z.infer<(typeof P)['consultar_transferencias']>, ctx, descartes);
      case 'consultar_ordenes_compra':
        return this.ordenes(p as z.infer<(typeof P)['consultar_ordenes_compra']>, ctx);
      case 'consultar_pedidos':
        return this.pedidos(p as z.infer<(typeof P)['consultar_pedidos']>, ctx, descartes);
    }
  }

  // ---------- infraestructura común ----------

  private llamada(ctx: ContextoEjecucion): LlamadaServicio {
    return { token: ctx.token, requestId: ctx.requestId, signal: ctx.signal, timeoutMs: this.timeoutMs };
  }

  private exigirLectura(ctx: ContextoEjecucion, dominio: Dominio) {
    if (!puede(ctx.user.rol, dominio, 'leer')) throw new Denegado(`rol sin lectura en ${dominio}`);
  }

  private async get(servicio: Servicio, path: string, ctx: ContextoEjecucion): Promise<unknown> {
    const r = await this.servicios.get(servicio, path, this.llamada(ctx));
    if (r.ok) return r.body;
    throw new ErrorServicio(r.status === 0 && r.motivo === 'timeout' ? -1 : r.status);
  }

  private async pagina(servicio: Servicio, path: string, ctx: ContextoEjecucion): Promise<Pagina> {
    const b = comoObjeto(await this.get(servicio, path, ctx));
    const filas = comoLista(b.data);
    return { filas, total: entero(b.total) ?? filas.length };
  }

  /** Segunda barrera: descarta filas fuera del alcance y deja una alerta en el log (nunca las filas). */
  private barrera<T>(
    filas: T[],
    dentro: (f: T) => boolean,
    ctx: ContextoEjecucion,
    herramienta: NombreHerramienta,
    descartes: { n: number },
  ): T[] {
    const ok = filas.filter(dentro);
    const fuera = filas.length - ok.length;
    if (fuera > 0) {
      descartes.n += fuera;
      ctx.log.warn(
        {
          alerta: 'filas_fuera_de_alcance',
          herramienta,
          descartadas: fuera,
          usuario: ctx.user.idUsuario,
          rol: ctx.user.rol,
        },
        'el servicio devolvió filas fuera del alcance del usuario; se descartaron',
      );
    }
    return ok;
  }

  private async resolverSede(valor: string, ctx: ContextoEjecucion): Promise<SedeCat> {
    const sedes = await this.catalogo.sedes(this.llamada(ctx));
    const v = normalizar(valor).replace(/^sede\s+/, '');
    const base = (s: SedeCat) => normalizar(s.nombre).replace(/^sede\s+/, '');
    let c: SedeCat[] = /^\d{1,5}$/.test(v) ? sedes.filter((s) => s.id_sede === Number(v)) : [];
    if (!c.length) c = sedes.filter((s) => base(s) === v);
    if (!c.length && (v === 'cd' || v === 'centro'))
      c = sedes.filter((s) => base(s).startsWith('centro de distribucion'));
    if (!c.length && v.length >= 3) c = sedes.filter((s) => base(s).includes(v));
    if (c.length === 1) return c[0]!;
    const nombres = sedes.map((s) => s.nombre).join(', ');
    throw new ParametroInvalido(
      c.length > 1
        ? `Varias sedes coinciden con «${valor}»: ${c.map((s) => s.nombre).join(', ')}.`
        : `No reconozco la sede «${valor}». Sedes: ${nombres}.`,
    );
  }

  private async resolverAlmacen(valor: string, ctx: ContextoEjecucion): Promise<AlmacenCat> {
    const almacenes = await this.catalogo.almacenes(this.llamada(ctx));
    const v = normalizar(valor);
    let c = almacenes.filter((a) => normalizar(a.nombre) === v);
    if (!c.length && v.length >= 3) c = almacenes.filter((a) => normalizar(a.nombre).includes(v));
    if (c.length === 1) return c[0]!;
    if (c.length > 1)
      throw new ParametroInvalido(
        `Varios almacenes coinciden con «${valor}»: ${c
          .slice(0, 10)
          .map((a) => `${a.nombre} (${a.sede ?? 'sede ' + a.id_sede})`)
          .join(', ')}.`,
      );
    throw new ParametroInvalido(`No reconozco el almacén «${valor}».`);
  }

  // ---------- buscar_productos (catálogo: todos los roles, global) ----------

  private async productos(p: z.infer<(typeof P)['buscar_productos']>, ctx: ContextoEjecucion) {
    this.exigirLectura(ctx, 'catalogo');
    let idCategoria: number | undefined;
    if (p.categoria) {
      const cats = await this.catalogo.categorias(this.llamada(ctx));
      const v = normalizar(p.categoria);
      const c = cats.filter((x) => normalizar(x.nombre) === v || normalizar(x.nombre).includes(v));
      if (c.length !== 1)
        throw new ParametroInvalido(
          c.length
            ? `Varias categorías coinciden: ${c.map((x) => x.nombre).join(', ')}.`
            : `No reconozco la categoría «${p.categoria}». Categorías: ${cats.map((x) => x.nombre).join(', ')}.`,
        );
      idCategoria = c[0]!.id_categoria;
    }
    const r = await this.pagina(
      'catalogo',
      `/v1/productos?${qs({ page: 1, pageSize: 20, q: p.texto, id_categoria: idCategoria, estado: p.estado })}`,
      ctx,
    );
    return listado(r.filas, PRODUCTO, { total: r.total });
  }

  // ---------- consultar_existencias (inventarios; INVENTARIO solo su sede) ----------

  private async existencias(
    p: z.infer<(typeof P)['consultar_existencias']>,
    ctx: ContextoEjecucion,
    descartes: { n: number },
  ) {
    this.exigirLectura(ctx, 'inventarios');
    const propia = sedeDeAlcance(ctx.user, 'inventarios');
    let sedeP: SedeCat | undefined;
    let almacen: AlmacenCat | undefined;
    if (p.sede) {
      sedeP = await this.resolverSede(p.sede, ctx);
      if (propia !== null && sedeP.id_sede !== propia) throw new Denegado('sede ajena');
    }
    if (p.almacen) {
      almacen = await this.resolverAlmacen(p.almacen, ctx);
      if (propia !== null && almacen.id_sede !== propia) throw new Denegado('almacén de otra sede');
      if (sedeP && almacen.id_sede !== sedeP.id_sede)
        throw new ParametroInvalido(`El almacén ${almacen.nombre} no pertenece a ${sedeP.nombre}.`);
    }
    const objetivo = propia ?? sedeP?.id_sede ?? almacen?.id_sede;

    if (p.modo === 'resumen') {
      const filas = comoLista(
        await this.get(
          'inventarios',
          `/v1/inventarios/resumen${objetivo !== undefined ? `?${qs({ id_sede: objetivo })}` : ''}`,
          ctx,
        ),
      );
      const ok = this.barrera(
        filas,
        (f) => objetivo === undefined || f.id_sede === objetivo,
        ctx,
        'consultar_existencias',
        descartes,
      );
      return listado(ok, RESUMEN, {
        nota:
          p.producto || p.alerta || p.almacen
            ? 'El resumen es por sede; no aplica otros filtros.'
            : undefined,
      });
    }

    const r = await this.pagina(
      'inventarios',
      `/v1/inventarios?${qs({
        page: 1,
        pageSize: 20,
        id_sede: objetivo,
        id_almacen: almacen?.id_almacen,
        q: p.producto,
        bajoMinimo: p.alerta === 'bajo_minimo' ? true : undefined,
        agotado: p.alerta === 'agotado' ? true : undefined,
        sort: p.alerta ? '-faltante' : undefined,
      })}`,
      ctx,
    );
    const ok = this.barrera(
      r.filas,
      (f) =>
        (objetivo === undefined || f.id_sede === objetivo) &&
        (almacen === undefined || f.id_almacen === almacen.id_almacen),
      ctx,
      'consultar_existencias',
      descartes,
    );
    return listado(ok, EXISTENCIA, { total: ok.length < r.filas.length ? ok.length : r.total });
  }

  // ---------- consultar_transferencias (inventarios; INVENTARIO: origen o destino en su sede) ----------

  private async transferencias(
    p: z.infer<(typeof P)['consultar_transferencias']>,
    ctx: ContextoEjecucion,
    descartes: { n: number },
  ) {
    this.exigirLectura(ctx, 'inventarios');
    const propia = sedeDeAlcance(ctx.user, 'inventarios');
    const visible = (o: unknown, d: unknown) => propia === null || o === propia || d === propia;

    if (p.numero) {
      const id = Number(p.numero.replace('#', ''));
      const t = comoObjeto(await this.get('inventarios', `/v1/transferencias/${id}`, ctx));
      const [ok] = this.barrera(
        [t],
        (f) => visible(f.id_sede_origen, f.id_sede_destino),
        ctx,
        'consultar_transferencias',
        descartes,
      );
      if (!ok) throw new Denegado('transferencia fuera de alcance');
      const base = proyectar(ok, TRANSFERENCIA);
      const lineas = sublista(ok.lineas, LINEA_TRANSFERENCIA);
      const dias = comoObjeto(ok.dias_en_transito);
      return registro(
        {
          ...base.fila,
          productos: lineas.filas,
          dias_en_transito:
            ok.dias_en_transito && typeof ok.dias_en_transito === 'object'
              ? {
                  hoy: entero(dias.hoy),
                  al_corte: entero(dias.corte),
                  fecha_corte: String(dias.fecha_corte ?? ''),
                }
              : null,
        },
        base.recortado || lineas.truncado,
      );
    }

    let origen = p.sede_origen ? (await this.resolverSede(p.sede_origen, ctx)).id_sede : undefined;
    let destino = p.sede_destino ? (await this.resolverSede(p.sede_destino, ctx)).id_sede : undefined;
    let nota: string | undefined;
    if (propia !== null) {
      if (origen !== undefined && destino !== undefined && origen !== propia && destino !== propia)
        throw new Denegado('transferencias entre sedes ajenas');
      if (origen !== undefined && destino === undefined && origen !== propia) {
        destino = propia;
        nota =
          'Solo se muestran las que llegan a la sede del usuario (su rol no ve transferencias entre otras sedes).';
      } else if (destino !== undefined && origen === undefined && destino !== propia) {
        origen = propia;
        nota =
          'Solo se muestran las que salen de la sede del usuario (su rol no ve transferencias entre otras sedes).';
      }
    }
    const porLado = (o: unknown, d: unknown) =>
      (origen === undefined || o === origen) && (destino === undefined || d === destino);

    if (p.en_transito) {
      const b = comoObjeto(await this.get('inventarios', '/v1/transferencias/en-transito', ctx));
      const almacenes = new Map(
        (await this.catalogo.almacenes(this.llamada(ctx))).map((a) => [a.id_almacen, a]),
      );
      const filas = comoLista(b.data).map((f) => {
        const o = almacenes.get(entero(f.id_almacen_origen) ?? -1);
        const d = almacenes.get(entero(f.id_almacen_destino) ?? -1);
        return {
          ...f,
          _so: o?.id_sede ?? null,
          _sd: d?.id_sede ?? null,
          sede_origen: o?.sede ?? null,
          sede_destino: d?.sede ?? null,
        };
      });
      const ok = this.barrera(
        filas,
        (f) => visible(f._so, f._sd),
        ctx,
        'consultar_transferencias',
        descartes,
      ).filter((f) => porLado(f._so, f._sd));
      const ignorados = p.estado || p.desde || p.hasta;
      return listado(ok, EN_TRANSITO, {
        nota:
          [nota, ignorados ? 'En tránsito no aplica filtros de estado ni de fecha.' : undefined]
            .filter(Boolean)
            .join(' ') || undefined,
        adicional: { fecha_corte: typeof b.fecha_corte === 'string' ? b.fecha_corte : null },
      });
    }

    const postFiltro = origen !== undefined || destino !== undefined;
    const r = await this.pagina(
      'inventarios',
      `/v1/transferencias?${qs({
        page: 1,
        pageSize: postFiltro ? 100 : 20,
        id_sede: propia ?? origen ?? destino,
        estado: p.estado,
        desde: p.desde,
        hasta: p.hasta,
      })}`,
      ctx,
    );
    const ok = this.barrera(
      r.filas,
      (f) => visible(f.id_sede_origen, f.id_sede_destino),
      ctx,
      'consultar_transferencias',
      descartes,
    ).filter((f) => porLado(f.id_sede_origen, f.id_sede_destino));
    return listado(ok, TRANSFERENCIA, {
      total: postFiltro ? ok.length : r.total,
      masDatos: postFiltro && r.total > r.filas.length,
      nota,
    });
  }

  // ---------- consultar_ordenes_compra (compras; global para los roles con acceso) ----------

  private async ordenes(p: z.infer<(typeof P)['consultar_ordenes_compra']>, ctx: ContextoEjecucion) {
    this.exigirLectura(ctx, 'compras');

    if (p.numero) {
      const id = Number(p.numero.replace(/^OC-?/i, ''));
      const o = comoObjeto(await this.get('compras', `/v1/ordenes/${id}`, ctx));
      const base = proyectar(o, ORDEN);
      const lineas = sublista(o.lineas, LINEA_ORDEN);
      const recepciones = sublista(o.recepciones, RECEPCION);
      return registro(
        {
          ...base.fila,
          productos: lineas.filas,
          detalle_recepciones: recepciones.filas,
          recepcion_en_proceso: !!o.recepcion_en_proceso,
        },
        base.recortado || lineas.truncado || recepciones.truncado,
      );
    }

    let idProveedor: number | undefined;
    if (p.proveedor) {
      // Solo por razón social: nunca se busca por identificación, correo ni teléfono.
      if (/^[\d\s.-]+$/.test(p.proveedor) || p.proveedor.includes('@'))
        throw new ParametroInvalido('Indica el nombre (razón social) del proveedor.');
      const v = normalizar(p.proveedor);
      const provs = await this.catalogo.proveedores(this.llamada(ctx));
      const exactos = provs.filter((x) => normalizar(x.razon_social) === v);
      const c = exactos.length ? exactos : provs.filter((x) => normalizar(x.razon_social).includes(v));
      if (c.length !== 1)
        throw new ParametroInvalido(
          c.length
            ? `Varios proveedores coinciden: ${c
                .slice(0, 8)
                .map((x) => x.razon_social)
                .join(', ')}${c.length > 8 ? '…' : ''}.`
            : `No encuentro un proveedor con el nombre «${p.proveedor}».`,
        );
      idProveedor = c[0]!.id_proveedor;
    }
    const destino = p.almacen_destino ? await this.resolverAlmacen(p.almacen_destino, ctx) : undefined;

    if (p.modo === 'pendientes') {
      const b = comoObjeto(
        await this.get(
          'compras',
          `/v1/ordenes/pendientes?${qs({
            page: 1,
            pageSize: 20,
            id_proveedor: idProveedor,
            id_almacen_destino: destino?.id_almacen,
            q: p.producto,
          })}`,
          ctx,
        ),
      );
      const filas = comoLista(b.data);
      return listado(filas, PENDIENTE, {
        total: entero(b.total) ?? filas.length,
        adicional: { unidades_pendientes: entero(b.unidades_pendientes) },
      });
    }

    const abiertas = p.estado === 'ABIERTAS' || p.vencidas ? true : undefined;
    const r = await this.pagina(
      'compras',
      `/v1/ordenes?${qs({
        page: 1,
        pageSize: p.vencidas ? 100 : 20,
        estado: p.estado && p.estado !== 'ABIERTAS' ? p.estado : undefined,
        abiertas,
        id_proveedor: idProveedor,
        id_almacen_destino: destino?.id_almacen,
        desde: p.desde,
        hasta: p.hasta,
      })}`,
      ctx,
    );
    const filas = p.vencidas ? r.filas.filter((f) => f.vencida === true) : r.filas;
    return listado(filas, ORDEN, {
      total: p.vencidas ? filas.length : r.total,
      masDatos: !!p.vencidas && r.total > r.filas.length,
    });
  }

  // ---------- consultar_pedidos (ventas; VENDEDOR solo su sede) ----------

  private async pedidos(
    p: z.infer<(typeof P)['consultar_pedidos']>,
    ctx: ContextoEjecucion,
    descartes: { n: number },
  ) {
    this.exigirLectura(ctx, 'ventas');
    const propia = sedeDeAlcance(ctx.user, 'ventas');

    if (p.numero) {
      const m = /^(?:PV-?)?(\d{1,5})-(\d{1,15})$/i.exec(p.numero)!;
      const idSede = Number(m[1]);
      const idPedido = Number(m[2]);
      if (!Number.isSafeInteger(idPedido) || idSede < 1 || idSede > 32767)
        throw new ParametroInvalido('El número de pedido no es válido.');
      if (propia !== null && idSede !== propia) throw new Denegado('pedido de otra sede');
      const d = comoObjeto(await this.get('ventas', `/v1/pedidos/${idSede}/${idPedido}`, ctx));
      const [ok] = this.barrera(
        [d],
        (f) => f.id_sede === idSede && (propia === null || f.id_sede === propia),
        ctx,
        'consultar_pedidos',
        descartes,
      );
      if (!ok) throw new Denegado('pedido fuera de alcance');
      const base = proyectar(ok, PEDIDO);
      const lineas = sublista(ok.lineas, LINEA_PEDIDO);
      const pagos = sublista(ok.pagos, PAGO);
      const devs = sublista(ok.devoluciones, DEVOLUCION);
      return registro(
        {
          ...base.fila,
          productos: lineas.filas,
          pagos: pagos.filas,
          devoluciones: devs.filas,
          despacho_en_proceso: !!ok.despacho_pendiente,
        },
        base.recortado || lineas.truncado || pagos.truncado || devs.truncado,
      );
    }

    let sedeP: SedeCat | undefined;
    let almacen: AlmacenCat | undefined;
    if (p.sede) {
      sedeP = await this.resolverSede(p.sede, ctx);
      if (propia !== null && sedeP.id_sede !== propia) throw new Denegado('sede ajena');
    }
    if (p.almacen) {
      almacen = await this.resolverAlmacen(p.almacen, ctx);
      if (propia !== null && almacen.id_sede !== propia) throw new Denegado('almacén de otra sede');
      if (sedeP && almacen.id_sede !== sedeP.id_sede)
        throw new ParametroInvalido(`El almacén ${almacen.nombre} no pertenece a ${sedeP.nombre}.`);
    }
    const objetivo = propia ?? sedeP?.id_sede ?? almacen?.id_sede;
    const r = await this.pagina(
      'ventas',
      `/v1/pedidos?${qs({
        page: 1,
        pageSize: 20,
        id_sede: objetivo,
        id_almacen: almacen?.id_almacen,
        estado: p.estado,
        abiertos: p.abiertos ? true : undefined,
        con_saldo: p.con_saldo ? true : undefined,
        desde: p.desde,
        hasta: p.hasta,
      })}`,
      ctx,
    );
    const ok = this.barrera(
      r.filas,
      (f) => objetivo === undefined || f.id_sede === objetivo,
      ctx,
      'consultar_pedidos',
      descartes,
    );
    return listado(ok, PEDIDO, { total: ok.length < r.filas.length ? ok.length : r.total });
  }
}
