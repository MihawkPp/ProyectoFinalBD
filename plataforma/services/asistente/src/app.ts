import { buildServer } from '@empresa/shared';
import type { Config } from './config';
import { cargarRecursos, canarioDe } from './recursos';
import { ServiciosHttp, type ServiciosPort } from './clients/servicios.client';
import { CatalogoCache } from './clients/catalogo.cache';
import { AnthropicLlm, type LlmPort } from './clients/llm';
import { EjecutorHerramientas } from './tools/ejecutor';
import { ConstructorPrompt } from './services/prompt';
import { ChatService } from './services/chat.service';
import { LimitesChat } from './services/limites';
import { BODY_LIMIT, chatRoutes } from './routes/chat.routes';

export interface AppDeps {
  /** Modelo simulado en pruebas; null = sin modelo (el chat responde 503). */
  llm?: LlmPort | null;
  /** Servicios simulados en pruebas. */
  servicios?: ServiciosPort;
  reloj?: () => Date;
}

export async function buildApp(config: Config, deps: AppDeps = {}) {
  const app = await buildServer({
    service: 'asistente',
    description: 'Asistente de IA de solo lectura: guía de uso y consultas con los permisos del usuario.',
    trustProxy: config.trustProxy,
    docs: config.NODE_ENV !== 'production',
    bodyLimit: BODY_LIMIT,
  });

  const recursos = cargarRecursos();
  const reloj = deps.reloj ?? (() => new Date());
  const servicios = deps.servicios ?? new ServiciosHttp(config.upstreams);
  const catalogo = new CatalogoCache(servicios);
  const llm =
    deps.llm !== undefined
      ? deps.llm
      : config.ANTHROPIC_API_KEY
        ? new AnthropicLlm(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL, config.CHAT_MAX_OUTPUT_TOKENS)
        : null;
  if (!llm) app.log.warn('ANTHROPIC_API_KEY no está configurada: el chat responderá 503.');
  if (!config.CHAT_ENABLED) app.log.warn('CHAT_ENABLED=false: el chat responderá 503.');

  const chat = llm
    ? new ChatService({
        config,
        llm,
        ejecutor: new EjecutorHerramientas(servicios, catalogo, config.CHAT_TOOL_TIMEOUT_MS),
        prompt: new ConstructorPrompt(recursos),
        catalogo,
        canario: canarioDe(recursos.system),
        reloj,
      })
    : null;
  const limites = new LimitesChat(config.CHAT_RATE_LIMIT_PER_MIN, config.CHAT_DAILY_LIMIT, reloj);
  await chatRoutes(app, { config, chat, limites });
  return app;
}
