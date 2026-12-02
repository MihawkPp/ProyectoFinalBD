// Llamadas a inventarios: verificación de stock (lectura) y movimientos idempotentes de la saga.
import { InternalClient } from '@empresa/shared';

export interface MovimientoBody {
  tipo: 'ENTRADA' | 'SALIDA';
  items: { id_almacen: number; id_producto: number; cantidad: number }[];
  referencia: string;
  idempotencyKey: string;
  id_usuario?: number;
}

export interface ExistenciasAlmacen {
  id_almacen: number;
  id_sede: number;
  existencias: { id_producto: number; existencia_actual: number; stock_minimo: number }[];
}

export interface InventariosPort {
  movimiento(body: MovimientoBody, requestId?: string): Promise<unknown>;
  existencias(idAlmacen: number, ids: number[], requestId?: string): Promise<ExistenciasAlmacen>;
}

export class InventariosClient implements InventariosPort {
  private readonly lectura: InternalClient;
  private readonly escritura: InternalClient;
  constructor(opts: { baseUrl: string; serviceToken: string }) {
    this.lectura = new InternalClient({ ...opts, service: 'inventarios', timeoutMs: 5_000 });
    // Neon puede estar despertando: margen mayor en los movimientos.
    this.escritura = new InternalClient({ ...opts, service: 'inventarios', timeoutMs: 15_000 });
  }
  movimiento(body: MovimientoBody, requestId?: string) {
    return this.escritura.post('/internal/movimientos', body, { requestId });
  }
  existencias(idAlmacen: number, ids: number[], requestId?: string) {
    return this.lectura.post<ExistenciasAlmacen>(
      '/internal/existencias/consulta',
      { id_almacen: idAlmacen, ids },
      { requestId },
    );
  }
}
