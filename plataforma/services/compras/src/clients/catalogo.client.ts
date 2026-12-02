// Datos de catálogo que necesita compras, por HTTP (nunca de la base de catálogo).
// Almacenes, productos y proveedores son pocos: se cachea una instantánea unos segundos; si catálogo
// no responde se usa la última copia. Los costos de referencia se piden siempre frescos.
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
  unidad_medida?: string;
  estado: string;
}
export interface ProveedorCat {
  id_proveedor: number;
  identificacion: string;
  razon_social: string;
  ciudad: string;
  estado: string;
}
export interface CostoCat {
  id_producto: number;
  id_proveedor: number;
  costo_referencia: string;
  plazo_entrega_dias: number;
}
export interface Snapshot {
  almacenes: Map<number, AlmacenCat>;
  productos: Map<number, ProductoCat>;
  proveedores: Map<number, ProveedorCat>;
}

export interface CatalogoPort {
  snapshot(requestId?: string): Promise<Snapshot>;
  /** Fuerza datos frescos en la próxima lectura (antes de validar una escritura). */
  invalidate(): void;
  costos(idProveedor: number, ids: number[], requestId?: string): Promise<CostoCat[]>;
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
        const [almacenes, productos, proveedores] = await Promise.all([
          this.http.get<AlmacenCat[]>('/internal/almacenes', { requestId }),
          this.http.get<ProductoCat[]>('/internal/productos', { requestId }),
          this.http.get<ProveedorCat[]>('/internal/proveedores', { requestId }),
        ]);
        const data: Snapshot = {
          almacenes: new Map(almacenes.map((a) => [a.id_almacen, a])),
          productos: new Map(productos.map((p) => [p.id_producto, p])),
          proveedores: new Map(proveedores.map((p) => [p.id_proveedor, p])),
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

  invalidate() {
    this.cache = null;
  }

  costos(idProveedor: number, ids: number[], requestId?: string) {
    return this.http.post<CostoCat[]>(
      '/internal/producto-proveedor/costos',
      { id_proveedor: idProveedor, ids },
      { requestId },
    );
  }
}
