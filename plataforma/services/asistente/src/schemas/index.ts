// Entrada de POST /v1/chat. Todo lo que no sea {role: 'user'|'assistant', content: string} se RECHAZA (400):
// bloques tool_use/tool_result, system, arrays, imágenes o campos extra nunca llegan al modelo.
import { z } from 'zod';
import type { Config } from '../config';

export interface MensajeChat {
  role: 'user' | 'assistant';
  content: string;
}

/** Tope duro de mensajes por petición (antes de recortar el historial); el cuerpo además tiene ~64 KB. */
export const MAX_MENSAJES_ENTRADA = 50;

export function chatBodySchema(
  c: Pick<Config, 'CHAT_MAX_MESSAGE_CHARS' | 'CHAT_MAX_ASSISTANT_CHARS'>,
): z.ZodType<{ messages: MensajeChat[] }> {
  const mensaje = z
    .object({
      role: z.enum(['user', 'assistant']),
      content: z.string(),
    })
    .strict();
  return z
    .object({ messages: z.array(mensaje).min(1).max(MAX_MENSAJES_ENTRADA) })
    .strict()
    .superRefine((b, ctx) => {
      b.messages.forEach((m, i) => {
        const largo = m.content.length;
        if (m.role === 'user' && m.content.trim().length === 0)
          ctx.addIssue({
            code: 'custom',
            path: ['messages', i, 'content'],
            message: 'El mensaje está vacío.',
          });
        if (m.role === 'user' && largo > c.CHAT_MAX_MESSAGE_CHARS)
          ctx.addIssue({
            code: 'custom',
            path: ['messages', i, 'content'],
            message: `Máximo ${c.CHAT_MAX_MESSAGE_CHARS} caracteres por mensaje.`,
          });
        if (m.role === 'assistant' && largo > c.CHAT_MAX_ASSISTANT_CHARS)
          ctx.addIssue({
            code: 'custom',
            path: ['messages', i, 'content'],
            message: `Máximo ${c.CHAT_MAX_ASSISTANT_CHARS} caracteres por respuesta del asistente.`,
          });
        if (i > 0 && b.messages[i - 1]!.role === m.role)
          ctx.addIssue({
            code: 'custom',
            path: ['messages', i, 'role'],
            message: 'Los mensajes deben alternar entre usuario y asistente.',
          });
      });
      if (b.messages.at(-1)?.role !== 'user')
        ctx.addIssue({
          code: 'custom',
          path: ['messages'],
          message: 'El último mensaje debe ser del usuario.',
        });
    });
}

/** Últimos `max` mensajes; si el primero queda del asistente, se descarta (el historial empieza en el usuario). */
export function recortarHistorial(mensajes: MensajeChat[], max: number): MensajeChat[] {
  const r = mensajes.slice(-max);
  return r[0]?.role === 'assistant' ? r.slice(1) : r;
}
