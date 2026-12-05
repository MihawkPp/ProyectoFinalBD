// Datos de catálogo para traducir nombres (sede, almacén, categoría, proveedor) a ids y almacén → sede.
// Se consultan por las rutas /v1 con el JWT del usuario. Catálogo lo leen TODOS los roles, por eso la copia en
// memoria se comparte entre usuarios sin dar a nadie más acceso del que ya tiene.
// De proveedores solo se guardan id y razón social: identificación, correo y teléfono nunca se retienen.
import type { LlamadaServicio, ServiciosPort } from './servicios.client';

export interface SedeCat {
  id_sede: number;
  nombre: string;
}
export interface AlmacenCat {
  id_almacen: number;
  id_sede: number;
  nombre: string;
  sede: string | null;
  tipo_almacen: string;
}
export interface CategoriaCat {
  id_categoria: number;
  nombre: string;
}
export interface ProveedorCat {
  id_proveedor: number;
  razon_social: string;
}

/** Error de un servicio al consultar catálogo (el ejecutor lo traduce a un resultado genérico). */
export class ErrorServicio extends Error {
  constructor(readonly status: number) {
    super(`servicio respondió ${status}`);
    this.name = 'ErrorServicio';
  }
}

const TTL_MS = 5 * 60_000;
const MAX_PAGINAS = 10;

const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const txt = (v: unknown) => (typeof v === 'string' ? v : null);

export class CatalogoCache {
  private readonly cache = new Map<string, { vence: number; datos: unknown[] }>();
  private readonly enCurso = new Map<string, { p: Promise<unknown[]>; token: string }>();
  private readonly nombresSede = new Map<number, { vence: number; nombre: string }>();

  constructor(
    private readonly servicios: ServiciosPort,
    private readonly ttlMs = TTL_MS,
    private readonly reloj: () => number = () => Date.now(),
  ) {}

  sedes(ctx: LlamadaServicio) {
    return this.lista<SedeCat>('sedes', '/v1/sedes', ctx, (r) => {
      const id = num(r.id_sede);
      const nombre = txt(r.nombre);
      return id !== null && nombre ? { id_sede: id, nombre } : null;
    });
  }

  almacenes(ctx: LlamadaServicio) {
    return this.lista<AlmacenCat>('almacenes', '/v1/almacenes', ctx, (r) => {
      const id = num(r.id_almacen);
      const sede = num(r.id_sede);
      const nombre = txt(r.nombre);
      return id !== null && sede !== null && nombre
        ? {
            id_almacen: id,
            id_sede: sede,
            nombre,
            sede: txt(r.sede),
            tipo_almacen: txt(r.tipo_almacen) ?? '',
          }
        : null;
    });
  }

  categorias(ctx: LlamadaServicio) {
    return this.lista<CategoriaCat>('categorias', '/v1/categorias', ctx, (r) => {
      const id = num(r.id_categoria);
      const nombre = txt(r.nombre);
      return id !== null && nombre ? { id_categoria: id, nombre } : null;
    });
  }

  proveedores(ctx: LlamadaServicio) {
    return this.lista<ProveedorCat>('proveedores', '/v1/proveedores', ctx, (r) => {
      const id = num(r.id_proveedor);
      const razon = txt(r.razon_social);
      return id !== null && razon ? { id_proveedor: id, razon_social: razon } : null;
    });
  }

  /** Nombre de una sede (para el bloque informativo del prompt). Si falla, null. */
  async nombreSede(id: number, ctx: LlamadaServicio): Promise<string | null> {
    const c = this.nombresSede.get(id);
    if (c && c.vence > this.reloj()) return c.nombre;
    const r = await this.servicios.get('catalogo', `/v1/sedes/${id}`, ctx).catch(() => null);
    const nombre = r?.ok ? txt((r.body as Record<string, unknown> | null)?.nombre) : null;
    if (nombre) this.nombresSede.set(id, { vence: this.reloj() + this.ttlMs, nombre });
    return nombre;
  }

  private async lista<T>(
    clave: string,
    path: string,
    ctx: LlamadaServicio,
    pick: (r: Record<string, unknown>) => T | null,
  ): Promise<T[]> {
    const c = this.cache.get(clave);
    if (c && c.vence > this.reloj()) return c.datos as T[];
    const previa = this.enCurso.get(clave);
    let datos: unknown[];
    if (previa && previa.token !== ctx.token) {
      // Descarga en curso con el token de otro usuario: si falla (p. ej. su sesión venció), se repite con el propio.
      datos = await previa.p.catch(() => this.descargar(path, ctx, pick));
    } else if (previa) {
      datos = await previa.p;
    } else {
      const p = this.descargar(path, ctx, pick).finally(() => this.enCurso.delete(clave));
      this.enCurso.set(clave, { p, token: ctx.token });
      datos = await p;
    }
    this.cache.set(clave, { vence: this.reloj() + this.ttlMs, datos });
    return datos as T[];
  }

  private async descargar<T>(
    path: string,
    ctx: LlamadaServicio,
    pick: (r: Record<string, unknown>) => T | null,
  ): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= MAX_PAGINAS; page++) {
      const r = await this.servicios.get('catalogo', `${path}?page=${page}&pageSize=200`, ctx);
      if (!r.ok) throw new ErrorServicio(r.status);
      const body = (r.body ?? {}) as { data?: unknown; totalPages?: unknown };
      const filas = Array.isArray(body.data) ? body.data : [];
      for (const f of filas) {
        if (f && typeof f === 'object') {
          const v = pick(f as Record<string, unknown>);
          if (v) out.push(v);
        }
      }
      const total = typeof body.totalPages === 'number' ? body.totalPages : 1;
      if (page >= total) break;
    }
    return out;
  }
}
