// Datos de catálogo que necesita inventarios, obtenidos por HTTP (nunca de la base de catálogo).
// Almacenes y productos son pocos y cambian poco: se cachea una instantánea por unos segundos.
// Si catálogo no responde y hay una instantánea anterior, se usa esa (lecturas siguen funcionando).
import { InternalClient, serviceUnavailable } from '@empresa/shared';

export interface AlmacenCat {
  id_almacen: number;
  id_sede: number;
  sede: string;
  nombre: string;
  tipo_almacen: string;
  estado: string;
}

export interface ProductoCat {
  id_producto: number;
  sku: string;
  nombre: string;
  id_categoria: number;
  categoria: string;
  estado: string;
}

export interface Snapshot {
  almacenes: Map<number, AlmacenCat>;
  productos: Map<number, ProductoCat>;
}

export interface CatalogoPort {
  snapshot(requestId?: string): Promise<Snapshot>;
}

export class CatalogoClient implements CatalogoPort {
  private cache: { at: number; data: Snapshot } | null = null;
  private inflight: Promise<Snapshot> | null = null;
  private readonly http: InternalClient;

  constructor(
    opts: { baseUrl: string; serviceToken: string },
    private readonly ttlMs: number,
  ) {
    this.http = new InternalClient({ ...opts, service: 'catálogo', timeoutMs: 5_000 });
  }

  async snapshot(requestId?: string): Promise<Snapshot> {
    if (this.cache && Date.now() - this.cache.at < this.ttlMs) return this.cache.data;
    this.inflight ??= (async () => {
      try {
        const [almacenes, productos] = await Promise.all([
          this.http.get<AlmacenCat[]>('/internal/almacenes', { requestId }),
          this.http.get<ProductoCat[]>('/internal/productos', { requestId }),
        ]);
        const data: Snapshot = {
          almacenes: new Map(almacenes.map((a) => [a.id_almacen, a])),
          productos: new Map(productos.map((p) => [p.id_producto, p])),
        };
        this.cache = { at: Date.now(), data };
        return data;
      } catch (e) {
        if (this.cache) return this.cache.data;
        throw e instanceof Error && e.name === 'AppError'
          ? e
          : serviceUnavailable('El servicio de catálogo no respondió.');
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** Tras crear o editar en catálogo no hay aviso: las escrituras de inventario piden datos frescos. */
  invalidate() {
    this.cache = null;
  }
}
