// Motor de movimientos de stock: una transacción, filas ordenadas, kardex en app_movimientos.
// Lo usan los ajustes, las transferencias y la ruta interna idempotente (compras y ventas).
import { conflict, type Queryable } from '@empresa/shared';
import {
  key,
  type Clave,
  type InventariosRepository,
  type MovimientosRepository,
} from '../repositories/inventarios.repo';
import type { Snapshot } from '../clients/catalogo.client';

export interface Item extends Clave {
  cantidad: number;
}

export interface Resultado extends Clave {
  cantidad: number;
  existencia_resultante: number;
}

export interface Faltante {
  id_almacen: number;
  id_producto: number;
  sku: string | null;
  producto: string | null;
  disponible: number;
  solicitado: number;
}

/** Fusiona líneas repetidas del mismo almacén y producto, y ordena por (sede, almacén, producto). */
export function normalizar(items: Item[]): Item[] {
  const m = new Map<string, Item>();
  for (const i of items) {
    const k = key(i);
    const prev = m.get(k);
    m.set(k, prev ? { ...prev, cantidad: prev.cantidad + i.cantidad } : { ...i });
  }
  return [...m.values()].sort(
    (a, b) => a.id_sede - b.id_sede || a.id_almacen - b.id_almacen || a.id_producto - b.id_producto,
  );
}

export class MotorMovimientos {
  constructor(
    private readonly inventarios: InventariosRepository,
    private readonly movimientos: MovimientosRepository,
  ) {}

  async aplicar(
    db: Queryable,
    tipo: 'ENTRADA' | 'SALIDA',
    items: Item[],
    ctx: { referencia: string; clave: string | null; idUsuario: number | null; snapshot?: Snapshot },
  ): Promise<Resultado[]> {
    const lista = normalizar(items);
    const actuales = await this.inventarios.lock(db, lista);

    if (tipo === 'SALIDA') {
      const faltantes: Faltante[] = [];
      for (const i of lista) {
        const disponible = actuales.get(key(i)) ?? 0;
        if (disponible < i.cantidad) {
          const p = ctx.snapshot?.productos.get(i.id_producto);
          faltantes.push({
            id_almacen: i.id_almacen,
            id_producto: i.id_producto,
            sku: p?.sku ?? null,
            producto: p?.nombre ?? null,
            disponible,
            solicitado: i.cantidad,
          });
        }
      }
      if (faltantes.length) {
        const f = faltantes[0]!;
        const nombre = f.sku ? `${f.sku} (${f.producto})` : `el producto ${f.id_producto}`;
        throw conflict(
          `Stock insuficiente para ${nombre}: disponible ${f.disponible}, solicitado ${f.solicitado}` +
            (faltantes.length > 1 ? ` y ${faltantes.length - 1} producto(s) más.` : '.'),
          { faltantes },
        );
      }
    }

    const out: Resultado[] = [];
    for (const i of lista) {
      const existencia =
        tipo === 'ENTRADA'
          ? await this.inventarios.entrada(db, i, i.cantidad)
          : (await this.inventarios.salida(db, i, i.cantidad))!;
      await this.movimientos.insert(db, {
        tipo,
        id_sede: i.id_sede,
        id_almacen: i.id_almacen,
        id_producto: i.id_producto,
        cantidad: tipo === 'ENTRADA' ? i.cantidad : -i.cantidad,
        existencia_resultante: existencia,
        referencia: ctx.referencia,
        clave_idempotencia: ctx.clave,
        motivo: null,
        id_usuario: ctx.idUsuario,
      });
      out.push({ ...i, existencia_resultante: existencia });
    }
    return out;
  }
}
