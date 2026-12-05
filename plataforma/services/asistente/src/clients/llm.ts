// Puerto del modelo de lenguaje y su implementación con el SDK oficial de Google (@google/genai), llamado solo desde
// el servidor. Las pruebas inyectan un modelo simulado con la misma interfaz.
// El adaptador traduce el formato de Gemini a valores neutros (stopReason, errores), así el bucle del chat no depende
// del proveedor.
import {
  ApiError,
  FinishReason,
  FunctionCallingConfigMode,
  GoogleGenAI,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponseUsageMetadata,
  type Part,
} from '@google/genai';

export interface UsoTokens {
  input: number;
  output: number;
  /** Tokens leídos de la caché implícita de Gemini (prefijo repetido del prompt). */
  cacheRead: number;
}

export interface HerramientaPedida {
  /** Id que asignó el modelo a la llamada ('' si no lo asignó). */
  id: string;
  nombre: string;
  input: unknown;
}

export interface MensajeLlm {
  /** 'assistant' se envía a Gemini como 'model'. */
  role: 'user' | 'assistant';
  /** Texto, o partes (respuesta previa del modelo tal cual, o resultados de herramientas). */
  content: string | Part[];
}

export interface PeticionLlm {
  /** Instrucciones + base de conocimiento + guía del rol + contexto de la sesión. */
  system: string;
  tools: FunctionDeclaration[];
  messages: MensajeLlm[];
  /** Última ronda: el modelo debe responder con texto, sin pedir más herramientas. */
  soloTexto: boolean;
}

export type MotivoFin = 'tool_use' | 'end_turn' | 'max_tokens';

export interface RespuestaLlm {
  /** Partes del turno (texto, pensamiento con su firma y llamadas) para devolverlas sin cambios en la siguiente ronda. */
  contenido: Part[];
  herramientas: HerramientaPedida[];
  stopReason: MotivoFin;
  uso: UsoTokens;
}

export interface LlmPort {
  turno(p: PeticionLlm, onTexto: (delta: string) => void, signal: AbortSignal): Promise<RespuestaLlm>;
}

export type CodigoErrorLlm =
  'ocupado' | 'no_disponible' | 'tiempo_agotado' | 'cancelado' | 'respuesta_bloqueada' | 'error_interno';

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
  if (e instanceof ApiError) {
    const s = e.status;
    if (s === 429) return new ErrorLlm('ocupado', s);
    if (s === 503) return new ErrorLlm('ocupado', s);
    if (s === 504) return new ErrorLlm('tiempo_agotado', s);
    if (s >= 500) return new ErrorLlm('no_disponible', s);
    // 400/401/403/404: clave inválida, modelo inexistente o petición mal formada. Es un error de configuración.
    return new ErrorLlm('error_interno', s);
  }
  if (e instanceof Error) {
    // Si el cliente se desconectó, el llamador ya lo detecta por su propia señal. Un aborto sin esa señal viene
    // del timeout del SDK.
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return new ErrorLlm('tiempo_agotado');
    // fetch falla con TypeError cuando no hay red o el DNS no resuelve.
    if (e.name === 'TypeError') return new ErrorLlm('no_disponible');
  }
  return new ErrorLlm('error_interno');
}

const n = (v: number | null | undefined) => (typeof v === 'number' ? v : 0);

/** Motivos de fin que significan que Gemini bloqueó la respuesta por sus políticas. */
const BLOQUEO = new Set<string>([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
]);

const aGemini = (messages: MensajeLlm[]): Content[] =>
  messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: typeof m.content === 'string' ? [{ text: m.content }] : m.content,
  }));

/** Resultado de una herramienta en el formato que espera Gemini (functionResponse). */
export function resultadoHerramienta(h: HerramientaPedida, contenido: string): Part {
  return {
    functionResponse: { ...(h.id ? { id: h.id } : {}), name: h.nombre, response: { output: contenido } },
  };
}

export class GeminiLlm implements LlmPort {
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly maxTokens: number,
  ) {
    // 45 s por llamada (el gateway corta a ASISTENTE_TIMEOUT_MS) y un reintento ante fallos transitorios.
    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: 45_000, retryOptions: { attempts: 2 } },
    });
  }

  async turno(p: PeticionLlm, onTexto: (delta: string) => void, signal: AbortSignal): Promise<RespuestaLlm> {
    try {
      const stream = await this.client.models.generateContentStream({
        model: this.model,
        contents: aGemini(p.messages),
        config: {
          systemInstruction: p.system,
          maxOutputTokens: this.maxTokens,
          tools: [{ functionDeclarations: p.tools }],
          toolConfig: {
            functionCallingConfig: {
              mode: p.soloTexto ? FunctionCallingConfigMode.NONE : FunctionCallingConfigMode.AUTO,
            },
          },
          abortSignal: signal,
        },
      });

      const partes: Part[] = [];
      let fin: string | undefined;
      let bloqueado = false;
      let uso: GenerateContentResponseUsageMetadata | undefined;
      for await (const chunk of stream) {
        if (chunk.promptFeedback?.blockReason) bloqueado = true;
        const c = chunk.candidates?.[0];
        for (const parte of c?.content?.parts ?? []) {
          // Se guardan todas las partes tal cual: Gemini exige recibir de vuelta las firmas de pensamiento.
          partes.push(parte);
          if (parte.text && !parte.thought) onTexto(parte.text);
        }
        if (c?.finishReason) fin = c.finishReason;
        if (chunk.usageMetadata) uso = chunk.usageMetadata;
      }
      if (bloqueado || (fin && BLOQUEO.has(fin))) throw new ErrorLlm('respuesta_bloqueada');

      const herramientas: HerramientaPedida[] = partes.flatMap((parte) =>
        parte.functionCall?.name
          ? [
              {
                id: parte.functionCall.id ?? '',
                nombre: parte.functionCall.name,
                input: parte.functionCall.args ?? {},
              },
            ]
          : [],
      );
      return {
        contenido: partes,
        herramientas,
        stopReason: herramientas.length
          ? 'tool_use'
          : fin === FinishReason.MAX_TOKENS
            ? 'max_tokens'
            : 'end_turn',
        uso: {
          input: n(uso?.promptTokenCount),
          output: n(uso?.candidatesTokenCount) + n(uso?.thoughtsTokenCount),
          cacheRead: n(uso?.cachedContentTokenCount),
        },
      };
    } catch (e) {
      if (signal.aborted) throw new ErrorLlm('cancelado');
      throw traducirErrorLlm(e);
    }
  }
}
