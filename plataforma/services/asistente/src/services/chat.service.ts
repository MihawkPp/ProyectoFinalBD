// Bucle del chat, solo en el servidor: modelo → herramientas (máx. 4 rondas) → respuesta en streaming.
// Los bloques tool_use / tool_result y el thinking nunca salen al cliente; solo texto, estados, errores y `done`.
// Los resultados de herramientas no persisten entre turnos: el cliente solo reenvía texto user/assistant.
import type { Config } from '../config';
import type { CatalogoCache } from '../clients/catalogo.cache';
import { traducirErrorLlm, type LlmPort, type MensajeLlm, type UsoTokens } from '../clients/llm';
import type { MensajeChat } from '../schemas';
import { ESTADO_HERRAMIENTA, HERRAMIENTAS, type NombreHerramienta } from '../tools/definiciones';
import type { ContextoEjecucion, EjecutorHerramientas } from '../tools/ejecutor';
import type { ConstructorPrompt } from './prompt';
import type { Emisor } from './sse';

export const MAX_RONDAS_HERRAMIENTAS = 4;
const TIMEOUT_NOMBRE_SEDE_MS = 3_000;

export const MENSAJES_ERROR: Record<string, string> = {
  ocupado: 'El asistente está muy solicitado en este momento. Intenta de nuevo en unos segundos.',
  no_disponible: 'El asistente no está disponible en este momento. Intenta de nuevo más tarde.',
  tiempo_agotado: 'La respuesta tardó demasiado. Intenta de nuevo.',
  sesion_expirada: 'Tu sesión expiró mientras respondía. Vuelve a enviar tu pregunta.',
  respuesta_bloqueada: 'No puedo ayudarte con eso. Pregúntame sobre el uso de Lara.',
  error_interno: 'Ocurrió un error inesperado. Intenta de nuevo.',
};

/**
 * Retiene el final del texto en streaming para que la marca de control del prompt nunca llegue al cliente,
 * aunque el modelo la parta entre varios fragmentos. Si aparece, corta la respuesta.
 */
export class GuardiaCanario {
  private pendiente = '';
  filtrado = false;
  private readonly patrones: string[];

  constructor(
    canario: string,
    private readonly emitir: (texto: string) => void,
  ) {
    const sufijo = canario.split('-').pop() ?? canario;
    this.patrones = [canario.toLowerCase(), sufijo.toLowerCase()];
  }

  /** Largo del final del texto pendiente que podría ser el comienzo de la marca. */
  private cola(): number {
    const bajo = this.pendiente.toLowerCase();
    let max = 0;
    for (const p of this.patrones)
      for (let k = Math.min(p.length - 1, bajo.length); k > max; k--)
        if (bajo.endsWith(p.slice(0, k))) {
          max = k;
          break;
        }
    return max;
  }

  push(delta: string) {
    if (this.filtrado) return;
    this.pendiente += delta;
    const bajo = this.pendiente.toLowerCase();
    if (this.patrones.some((p) => bajo.includes(p))) {
      this.filtrado = true;
      this.pendiente = '';
      return;
    }
    const corte = this.pendiente.length - this.cola();
    if (corte > 0) {
      this.emitir(this.pendiente.slice(0, corte));
      this.pendiente = this.pendiente.slice(corte);
    }
  }

  /** Al terminar: un comienzo largo de la marca que quedó retenido no se emite. */
  vaciar() {
    if (this.filtrado || !this.pendiente) return;
    const c = this.cola();
    const texto = c >= 6 ? this.pendiente.slice(0, this.pendiente.length - c) : this.pendiente;
    if (texto) this.emitir(texto);
    this.pendiente = '';
  }
}

interface RegistroHerramienta {
  nombre: string;
  parametros?: Record<string, unknown>;
  estado: string;
  filas: number;
  descartadas: number;
  ms: number;
}

export interface DepsChat {
  config: Pick<Config, 'CHAT_TOOL_TIMEOUT_MS'>;
  llm: LlmPort;
  ejecutor: EjecutorHerramientas;
  prompt: ConstructorPrompt;
  catalogo: CatalogoCache;
  canario: string;
  reloj: () => Date;
}

export class ChatService {
  constructor(private readonly d: DepsChat) {}

  async responder(ctx: ContextoEjecucion, historial: MensajeChat[], emisor: Emisor): Promise<void> {
    const t0 = Date.now();
    const uso: UsoTokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const herramientas: RegistroHerramienta[] = [];
    let rondas = 0;
    let resultado = 'ok';
    const pregunta = historial.at(-1)?.content ?? '';

    const error = (codigo: string) => {
      resultado = codigo;
      emisor.enviar({
        tipo: 'error',
        codigo,
        mensaje: MENSAJES_ERROR[codigo] ?? MENSAJES_ERROR.error_interno!,
        requestId: ctx.requestId,
      });
    };
    const guardia = new GuardiaCanario(this.d.canario, (texto) => emisor.enviar({ tipo: 'delta', texto }));

    try {
      const sedeNombre = await this.d.catalogo
        .nombreSede(ctx.user.idSede, {
          token: ctx.token,
          requestId: ctx.requestId,
          signal: ctx.signal,
          timeoutMs: Math.min(TIMEOUT_NOMBRE_SEDE_MS, this.d.config.CHAT_TOOL_TIMEOUT_MS),
        })
        .catch(() => null);
      const system = this.d.prompt.sistema(ctx.user, sedeNombre, this.d.reloj());
      const messages: MensajeLlm[] = historial.map((m) => ({ role: m.role, content: m.content }));

      for (let ronda = 0; ronda <= MAX_RONDAS_HERRAMIENTAS; ronda++) {
        rondas = ronda + 1;
        const r = await this.d.llm.turno(
          { system, tools: HERRAMIENTAS, messages, soloTexto: ronda === MAX_RONDAS_HERRAMIENTAS },
          (delta) => guardia.push(delta),
          ctx.signal,
        );
        uso.input += r.uso.input;
        uso.output += r.uso.output;
        uso.cacheRead += r.uso.cacheRead;
        uso.cacheWrite += r.uso.cacheWrite;
        if (guardia.filtrado) break;
        if (r.stopReason !== 'tool_use' || r.herramientas.length === 0 || ronda === MAX_RONDAS_HERRAMIENTAS) {
          if (r.stopReason === 'max_tokens') guardia.push('\n\n(La respuesta se recortó por longitud.)');
          break;
        }
        messages.push({ role: 'assistant', content: r.contenido });
        const resultados: unknown[] = [];
        for (const h of r.herramientas) {
          emisor.enviar({
            tipo: 'status',
            mensaje: ESTADO_HERRAMIENTA[h.nombre as NombreHerramienta] ?? 'Consultando…',
          });
          const t = Date.now();
          const res = await this.d.ejecutor.ejecutar(h.nombre, h.input, ctx);
          herramientas.push({
            nombre: h.nombre,
            parametros: res.parametros,
            estado: res.estado,
            filas: res.filas,
            descartadas: res.descartadas,
            ms: Date.now() - t,
          });
          if (res.sesionExpirada) {
            guardia.vaciar();
            error('sesion_expirada');
            return;
          }
          resultados.push({ type: 'tool_result', tool_use_id: h.id, content: res.contenido });
        }
        messages.push({ role: 'user', content: resultados });
      }

      guardia.vaciar();
      if (guardia.filtrado) {
        ctx.log.warn({ alerta: 'canario_en_respuesta', usuario: ctx.user.idUsuario }, 'respuesta bloqueada');
        error('respuesta_bloqueada');
        return;
      }
      emisor.enviar({ tipo: 'done' });
    } catch (e) {
      const err = traducirErrorLlm(e);
      if (err.codigo === 'cancelado' || ctx.signal.aborted) {
        resultado = 'cancelado';
      } else {
        if (err.codigo === 'error_interno')
          ctx.log.error({ err: { message: err.message, status: err.status } }, 'fallo del asistente');
        guardia.vaciar();
        error(err.codigo);
      }
    } finally {
      ctx.log.info(
        {
          evento: 'chat',
          usuario: ctx.user.idUsuario,
          rol: ctx.user.rol,
          pregunta: pregunta.slice(0, 200),
          mensajes: historial.length,
          rondas,
          herramientas,
          tokens: { entrada: uso.input, salida: uso.output },
          cache: { cache_read_input_tokens: uso.cacheRead, cache_creation_input_tokens: uso.cacheWrite },
          latencia_ms: Date.now() - t0,
          resultado,
        },
        'mensaje del asistente',
      );
      emisor.cerrar();
    }
  }
}
