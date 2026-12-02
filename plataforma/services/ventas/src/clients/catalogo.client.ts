// Datos de catálogo que necesita ventas, por HTTP (nunca de la base de catálogo).
// Almacenes, productos (con precio de lista) y clientes son pocos cientos: se cachea una instantánea unos
// segundos y, si catálogo no responde, se usa la última copia. Antes de validar una escritura se invalida.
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
  precio_lista: string;
  estado: string;
}
export interface ClienteCat {
  id_cliente: number;
  tipo_documento: string;
  num_documento: string;
  nombre_completo: string;
  correo?: string | null;
  telefono?: string | null;
  estado: string;
}
export interface Snapshot {
  almacenes: Map<number, AlmacenCat>;
  productos: Map<number, ProductoCat>;
  clientes: Map<number, ClienteCat>;
}

export interface CatalogoPort {
  snapshot(requestId?: string): Promise<Snapshot>;
  /** Fuerza datos frescos en la próxima lectura (antes de validar una escritura). */
  invalidate(): void;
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
        const [almacenes, productos, clientes] = await Promise.all([
          this.http.get<AlmacenCat[]>('/internal/almacenes', { requestId }),
          this.http.get<ProductoCat[]>('/internal/productos', { requestId }),
          this.http.get<ClienteCat[]>('/internal/clientes', { requestId }),
        ]);
        const data: Snapshot = {
          almacenes: new Map(almacenes.map((a) => [a.id_almacen, a])),
          productos: new Map(productos.map((p) => [p.id_producto, p])),
          clientes: new Map(clientes.map((c) => [c.id_cliente, c])),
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
}
