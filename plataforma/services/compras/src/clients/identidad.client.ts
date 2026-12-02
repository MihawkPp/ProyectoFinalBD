// Nombres de empleados (quién emitió una orden). Si identidad no responde, se muestran solo los ids.
import { InternalClient } from '@empresa/shared';

export interface EmpleadoRef {
  id_empleado: number;
  id_sede: number;
  nombre_completo: string;
  cargo: string;
  estado: string;
}

export interface IdentidadPort {
  empleados(ids: number[], requestId?: string): Promise<Map<number, EmpleadoRef>>;
}

export class IdentidadClient implements IdentidadPort {
  private readonly http: InternalClient;
  constructor(opts: { baseUrl: string; serviceToken: string }) {
    this.http = new InternalClient({ ...opts, service: 'identidad', timeoutMs: 3_000 });
  }
  async empleados(ids: number[], requestId?: string) {
    if (ids.length === 0) return new Map<number, EmpleadoRef>();
    try {
      const r = await this.http.post<EmpleadoRef[]>('/internal/empleados/lookup', { ids }, { requestId });
      return new Map(r.map((e) => [e.id_empleado, e]));
    } catch {
      return new Map<number, EmpleadoRef>();
    }
  }
}
