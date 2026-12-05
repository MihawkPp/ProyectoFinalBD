// POST /v1/chat: JWT obligatorio (cualquier rol), entrada estricta y respuesta en SSE.
// Orden: 401 (onRequest, antes de leer el cuerpo) → 503 si está apagado → 400 → 429 → streaming.
import {
  bearer,
  requireAuth,
  serviceUnavailable,
  tooManyRequests,
  unauthorized,
  type ServiceApp,
} from '@empresa/shared';
import type { Config } from '../config';
import { chatBodySchema, recortarHistorial, type MensajeChat } from '../schemas';
import type { ChatService } from '../services/chat.service';
import type { LimitesChat } from '../services/limites';
import { crearEmisor } from '../services/sse';

export const BODY_LIMIT = 64 * 1024;

export async function chatRoutes(
  app: ServiceApp,
  deps: { config: Config; chat: ChatService | null; limites: LimitesChat },
) {
  const { config, chat, limites } = deps;
  const auth = requireAuth(config.JWT_SECRET);

  app.post(
    '/v1/chat',
    {
      bodyLimit: BODY_LIMIT,
      schema: {
        tags: ['chat'],
        description:
          'Pregunta al asistente (solo lectura). Respuesta text/event-stream: delta, status, error, done.',
        body: chatBodySchema(config),
      },
      onRequest: [
        auth,
        async () => {
          if (!config.CHAT_ENABLED || !chat) throw serviceUnavailable('El asistente no está disponible.');
        },
      ],
      preHandler: async (req) => {
        const v = limites.intentar(req.user!.idUsuario);
        if (!v.ok)
          throw tooManyRequests(
            v.motivo === 'dia'
              ? 'Alcanzaste el límite diario de mensajes al asistente. Vuelve a intentarlo mañana.'
              : `Demasiados mensajes seguidos. Espera ${v.retryAfter} segundos.`,
            v.retryAfter,
          );
      },
    },
    async (req, reply) => {
      const token = bearer(req);
      if (!token || !req.user || !chat) throw unauthorized();
      const { messages } = req.body as { messages: MensajeChat[] };
      const historial = recortarHistorial(messages, config.CHAT_MAX_HISTORY);

      // Si el cliente se desconecta, se cancelan el modelo y las consultas en curso.
      const ctrl = new AbortController();
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded) ctrl.abort();
      });
      reply.hijack();
      const emisor = crearEmisor(reply.raw, req.id);
      await chat.responder(
        { user: req.user, token, requestId: req.id, signal: ctrl.signal, log: req.log },
        historial,
        emisor,
      );
    },
  );
}
