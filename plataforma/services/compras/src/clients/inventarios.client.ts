// Llamada a inventarios para la entrada de mercancía de una recepción (ruta interna idempotente).
import { InternalClient } from '@empresa/shared';

export interface MovimientoBody {
  tipo: 'ENTRADA' | 'SALIDA';
  items: { id_almacen: number; id_producto: number; cantidad: number }[];
  referencia: string;
  idempotencyKey: string;
  id_usuario?: number;
}

export interface InventariosPort {
  movimiento(body: MovimientoBody, requestId?: string): Promise<unknown>;
}

export class InventariosClient implements InventariosPort {
  private readonly http: InternalClient;
  constructor(opts: { baseUrl: string; serviceToken: string }) {
    // Neon puede estar despertando: margen mayor que en las lecturas.
    this.http = new InternalClient({ ...opts, service: 'inventarios', timeoutMs: 15_000 });
  }
  movimiento(body: MovimientoBody, requestId?: string) {
    return this.http.post('/internal/movimientos', body, { requestId });
  }
}
