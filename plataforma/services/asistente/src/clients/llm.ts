// Puerto del modelo de lenguaje y su implementación con el SDK oficial de Anthropic (llamado solo desde el servidor).
// Las pruebas inyectan un modelo simulado con la misma interfaz.
import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import type { BloqueSistema } from '../services/prompt';

export interface UsoTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface HerramientaPedida {
  id: string;
  nombre: string;
  input: unknown;
}

export interface MensajeLlm {
  role: 'user' | 'assistant';
  /** Texto, o bloques (respuesta previa del modelo tal cual, o resultados de herramientas). */
  content: string | unknown[];
}

export interface PeticionLlm {
  system: BloqueSistema[];
  tools: Anthropic.Tool[];
  messages: MensajeLlm[];
  /** Última ronda: el modelo debe responder con texto, sin pedir más herramientas. */
  soloTexto: boolean;
}

export interface RespuestaLlm {
  /** Contenido completo del turno (texto, thinking y tool_use) para devolverlo sin cambios en la siguiente ronda. */
  contenido: unknown[];
  herramientas: HerramientaPedida[];
  stopReason: string | null;
  uso: UsoTokens;
}

export interface LlmPort {
  turno(p: PeticionLlm, onTexto: (delta: string) => void, signal: AbortSignal): Promise<RespuestaLlm>;
}

export type CodigoErrorLlm = 'ocupado' | 'no_disponible' | 'tiempo_agotado' | 'cancelado' | 'error_interno';

export class ErrorLlm extends Error {
  constructor(
    readonly codigo: CodigoErrorLlm,
    readonly status?: number,
  ) {
    super(`modelo: ${codigo}${status ? ` (${status})` : ''}`);
    this.name = 'ErrorLlm';
  }
}

/** Traduce errores del SDK a códigos propios (sin propagar mensajes ni detalles del proveedor). */
export function traducirErrorLlm(e: unknown): ErrorLlm {
  if (e instanceof ErrorLlm) return e;
  if (e instanceof APIUserAbortError) return new ErrorLlm('cancelado');
  if (e instanceof APIConnectionTimeoutError) return new ErrorLlm('tiempo_agotado');
  if (e instanceof RateLimitError) return new ErrorLlm('ocupado', 429);
  if (e instanceof APIConnectionError) return new ErrorLlm('no_disponible');
  if (e instanceof APIError) {
    const s = e.status ?? 0;
    if (s === 529) return new ErrorLlm('ocupado', s);
    if (s >= 500) return new ErrorLlm('no_disponible', s);
    return new ErrorLlm('error_interno', s);
  }
  if (e instanceof Error && e.name === 'AbortError') return new ErrorLlm('cancelado');
  return new ErrorLlm('error_interno');
}

const n = (v: number | null | undefined) => (typeof v === 'number' ? v : 0);

export class AnthropicLlm implements LlmPort {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly maxTokens: number,
  ) {
    // Un reintento ante fallos transitorios; 45 s por llamada (el gateway corta a ASISTENTE_TIMEOUT_MS).
    this.client = new Anthropic({ apiKey, timeout: 45_000, maxRetries: 1 });
  }

  async turno(p: PeticionLlm, onTexto: (delta: string) => void, signal: AbortSignal): Promise<RespuestaLlm> {
    try {
      const stream = this.client.messages.stream(
        {
          model: this.model,
          max_tokens: this.maxTokens,
          system: p.system,
          tools: p.tools,
          messages: p.messages as Anthropic.MessageParam[],
          ...(p.soloTexto ? { tool_choice: { type: 'none' as const } } : {}),
          // Constante en toda la conversación para no invalidar la caché del prompt.
          output_config: { effort: 'low' },
        },
        { signal },
      );
      stream.on('text', (delta) => onTexto(delta));
      const m = await stream.finalMessage();
      return {
        contenido: m.content as unknown[],
        herramientas: m.content
          .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
          .map((b) => ({ id: b.id, nombre: b.name, input: b.input })),
        stopReason: m.stop_reason,
        uso: {
          input: n(m.usage.input_tokens),
          output: n(m.usage.output_tokens),
          cacheRead: n(m.usage.cache_read_input_tokens),
          cacheWrite: n(m.usage.cache_creation_input_tokens),
        },
      };
    } catch (e) {
      throw traducirErrorLlm(e);
    }
  }
}
