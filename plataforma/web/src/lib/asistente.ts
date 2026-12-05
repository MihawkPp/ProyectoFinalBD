// Lógica pura del asistente de IA (sin React): historial que se envía, preguntas sugeridas por rol y
// formato del texto de las respuestas. La conversación vive solo en memoria del navegador.
import { puede, type Dominio, type Rol } from '@empresa/shared/permissions';

export interface MensajeAsistente {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Respuesta que terminó en error: no se reenvía al servidor. */
  error?: boolean;
}

/** Deben coincidir con CHAT_MAX_MESSAGE_CHARS, CHAT_MAX_ASSISTANT_CHARS y CHAT_MAX_HISTORY del servidor. */
export const MAX_CARACTERES_PREGUNTA = 1000;
export const MAX_CARACTERES_RESPUESTA = 4000;
export const MAX_HISTORIAL = 10;

/**
 * Lo único que se envía: {role, content} de los últimos mensajes, alternados y terminando en el usuario.
 * Nunca usuario, rol ni sede (el servidor los toma del token). Las respuestas con error o vacías se omiten;
 * si quedan dos preguntas seguidas, se conserva la última.
 */
export function construirHistorial(
  mensajes: MensajeAsistente[],
  max = MAX_HISTORIAL,
): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of mensajes) {
    const content =
      m.role === 'assistant'
        ? m.content.slice(0, MAX_CARACTERES_RESPUESTA)
        : m.content.slice(0, MAX_CARACTERES_PREGUNTA);
    if (m.error || !content.trim()) continue;
    if (out.length && out[out.length - 1]!.role === m.role) out[out.length - 1] = { role: m.role, content };
    else out.push({ role: m.role, content });
  }
  while (out.length && out[out.length - 1]!.role !== 'user') out.pop();
  const ultimos = out.slice(-max);
  return ultimos[0]?.role === 'assistant' ? ultimos.slice(1) : ultimos;
}

interface Sugerencia {
  texto: string;
  /** Módulo que debe poder leer el rol (null = solo uso de la aplicación). */
  dominio: Dominio | null;
}

const SUGERENCIAS: Record<Rol, Sugerencia[]> = {
  VENDEDOR: [
    { texto: '¿Qué pedidos de mi sede tienen saldo pendiente?', dominio: 'ventas' },
    { texto: '¿Cómo registro un pago de un pedido?', dominio: 'ventas' },
    { texto: '¿Cuándo puedo anular un pedido?', dominio: 'ventas' },
  ],
  INVENTARIO: [
    { texto: '¿Qué productos están agotados en mi sede?', dominio: 'inventarios' },
    { texto: '¿Qué transferencias están en tránsito?', dominio: 'inventarios' },
    { texto: '¿Cómo registro un ajuste por conteo físico?', dominio: 'inventarios' },
  ],
  COMPRAS: [
    { texto: '¿Qué órdenes de compra están vencidas?', dominio: 'compras' },
    { texto: '¿Cómo registro una recepción parcial?', dominio: 'compras' },
    { texto: '¿Qué productos siguen pendientes por llegar?', dominio: 'compras' },
  ],
  ADMINISTRADOR: [
    { texto: '¿Qué productos están bajo el mínimo?', dominio: 'inventarios' },
    { texto: '¿Qué pedidos siguen abiertos en la Sede Norte?', dominio: 'ventas' },
    { texto: '¿Cómo restablezco la contraseña de un usuario?', dominio: 'identidad' },
  ],
  GERENCIA: [
    { texto: '¿Qué productos están bajo el mínimo?', dominio: 'inventarios' },
    { texto: '¿Qué órdenes de compra están vencidas?', dominio: 'compras' },
    { texto: '¿Qué muestra el reporte corporativo?', dominio: 'reportes' },
  ],
  AUDITOR: [
    { texto: '¿Qué registra la auditoría de accesos?', dominio: 'identidad' },
    { texto: '¿Qué pedidos tienen saldo pendiente?', dominio: 'ventas' },
    { texto: '¿Qué transferencias están en tránsito?', dominio: 'inventarios' },
  ],
};

/** 2 o 3 preguntas de ejemplo, solo de módulos que el rol puede ver. */
export function sugerenciasPara(rol: Rol): string[] {
  return SUGERENCIAS[rol]
    .filter((s) => s.dominio === null || puede(rol, s.dominio, 'leer'))
    .slice(0, 3)
    .map((s) => s.texto);
}

export type BloqueTexto = { tipo: 'p'; texto: string } | { tipo: 'ul' | 'ol'; items: string[] };

/**
 * Texto plano → párrafos y listas simples. Sin HTML ni markdown (React escapa todo): se quitan marcas comunes
 * como **negrita** o encabezados #, y no se generan enlaces ni imágenes.
 */
export function bloquesDeTexto(texto: string): BloqueTexto[] {
  const limpio = (s: string) =>
    s
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/^#{1,6}\s+/, '')
      .trim();
  const bloques: BloqueTexto[] = [];
  let parrafo: string[] = [];
  const cerrarParrafo = () => {
    if (parrafo.length) bloques.push({ tipo: 'p', texto: parrafo.join('\n') });
    parrafo = [];
  };
  for (const linea of texto.replace(/\r\n?/g, '\n').split('\n')) {
    const ul = /^\s*[-•*]\s+(.*)$/.exec(linea);
    const ol = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(linea);
    if (ul || ol) {
      cerrarParrafo();
      const tipo = ul ? 'ul' : 'ol';
      const item = limpio((ul ?? ol)![1]!);
      const ultimo = bloques[bloques.length - 1];
      if (ultimo && ultimo.tipo === tipo) ultimo.items.push(item);
      else bloques.push({ tipo, items: [item] });
    } else if (!linea.trim()) {
      cerrarParrafo();
    } else {
      parrafo.push(limpio(linea));
    }
  }
  cerrarParrafo();
  return bloques;
}

/** Mensaje amigable para un error HTTP del chat. */
export function mensajeErrorChat(status: number, retryAfter?: number, detalle?: string): string {
  if (status === 429)
    return retryAfter
      ? `Enviaste muchos mensajes seguidos. Espera ${retryAfter} segundos e intenta de nuevo.`
      : (detalle ?? 'Enviaste muchos mensajes seguidos. Espera un momento.');
  if (status === 503) return 'Asistente no disponible en este momento.';
  if (status === 401) return 'Tu sesión expiró. Inicia sesión de nuevo.';
  if (status === 400) return detalle ?? 'No se pudo enviar el mensaje.';
  if (status === 0) return detalle ?? 'No se pudo contactar al servidor. Revisa tu conexión.';
  return 'El asistente no pudo responder. Intenta de nuevo.';
}
