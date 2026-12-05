// Límites por usuario EN MEMORIA (sin tablas): N mensajes por minuto y M por día de Bogotá.
// Son adicionales al rate-limit por IP del gateway y NO se comparten entre instancias: con varias réplicas,
// cada una cuenta por separado (el límite efectivo se multiplica por el número de instancias).
import { todayBogota } from '@empresa/shared';

export type Veredicto = { ok: true } | { ok: false; motivo: 'minuto' | 'dia'; retryAfter: number };

const MINUTO_MS = 60_000;
const MAX_USUARIOS = 10_000;

/** Segundos que faltan para la medianoche de Bogotá (UTC−5, sin horario de verano). */
export function segundosHastaMedianocheBogota(ahora: Date): number {
  const bogota = new Date(ahora.getTime() - 5 * 3_600_000);
  const fin = Date.UTC(bogota.getUTCFullYear(), bogota.getUTCMonth(), bogota.getUTCDate() + 1);
  return Math.max(1, Math.ceil((fin - bogota.getTime()) / 1000));
}

export class LimitesChat {
  private readonly minuto = new Map<number, number[]>();
  private readonly dia = new Map<number, { fecha: string; n: number }>();

  constructor(
    private readonly porMinuto: number,
    private readonly porDia: number,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /** Registra un mensaje si cabe en ambos límites; si no, indica cuánto esperar. */
  intentar(idUsuario: number): Veredicto {
    const ahora = this.reloj();
    const t = ahora.getTime();
    const fecha = todayBogota(ahora);
    this.podar(t, fecha);

    const recientes = (this.minuto.get(idUsuario) ?? []).filter((x) => t - x < MINUTO_MS);
    const d = this.dia.get(idUsuario);
    const hoy = d && d.fecha === fecha ? d.n : 0;

    if (hoy >= this.porDia)
      return { ok: false, motivo: 'dia', retryAfter: segundosHastaMedianocheBogota(ahora) };
    if (recientes.length >= this.porMinuto) {
      const espera = Math.ceil((MINUTO_MS - (t - recientes[0]!)) / 1000);
      this.minuto.set(idUsuario, recientes);
      return { ok: false, motivo: 'minuto', retryAfter: Math.max(1, espera) };
    }
    recientes.push(t);
    this.minuto.set(idUsuario, recientes);
    this.dia.set(idUsuario, { fecha, n: hoy + 1 });
    return { ok: true };
  }

  /** Evita que los mapas crezcan sin control (usuarios inactivos o de días anteriores). */
  private podar(t: number, fecha: string) {
    if (this.minuto.size + this.dia.size < MAX_USUARIOS) return;
    for (const [k, v] of this.minuto) if (!v.some((x) => t - x < MINUTO_MS)) this.minuto.delete(k);
    for (const [k, v] of this.dia) if (v.fecha !== fecha) this.dia.delete(k);
  }
}
