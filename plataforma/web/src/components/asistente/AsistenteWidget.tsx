// Asistente de IA flotante (solo lectura). La conversación vive en memoria: se borra al recargar o al cerrar sesión.
// Solo se envían {role, content} de los últimos mensajes; usuario, rol y sede los toma el servidor del token.
// Usa solo tokens semánticos (bg-surface, text-fg, bg-accent…) para verse bien en Claro, Oscuro, Sistema y Lara.
// Capa z-40: por debajo de diálogos, menús y de los avisos (sonner), que siempre quedan encima.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Bot, Loader2, MessageCircle, RotateCcw, Send, X } from 'lucide-react';
import type { Rol } from '@empresa/shared/permissions';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { ApiError, apiStream, refreshSession } from '@/lib/api';
import {
  MAX_CARACTERES_PREGUNTA,
  bloquesDeTexto,
  construirHistorial,
  mensajeErrorChat,
  sugerenciasPara,
  type MensajeAsistente,
} from '@/lib/asistente';

export function AsistenteWidget() {
  const { usuario } = useAuth();
  if (!usuario) return null;
  // La clave reinicia el estado (y la conversación) si cambia el usuario.
  return <Asistente key={usuario.id_usuario} rol={usuario.rol} />;
}

const esCancelacion = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

function Asistente({ rol }: { rol: Rol }) {
  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState<MensajeAsistente[]>([]);
  const [entrada, setEntrada] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [estado, setEstado] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const contador = useRef(0);
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const lanzador = useRef<HTMLButtonElement>(null);
  const idPanel = useId();
  const idTitulo = useId();
  const idCampo = useId();
  const sugerencias = sugerenciasPara(rol);

  useEffect(() => {
    const c = ctrl;
    return () => c.current?.abort();
  }, []);
  useEffect(() => {
    const el = lista.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [mensajes, estado]);
  useEffect(() => {
    if (abierto) campo.current?.focus();
  }, [abierto]);

  const nuevoId = () => `m${++contador.current}`;
  const actualizar = (id: string, f: (m: MensajeAsistente) => MensajeAsistente) =>
    setMensajes((ms) => ms.map((m) => (m.id === id ? f(m) : m)));

  const cancelar = () => {
    ctrl.current?.abort();
    ctrl.current = null;
    setEnCurso(false);
    setEstado(null);
  };

  const cerrar = () => {
    cancelar();
    setAbierto(false);
    lanzador.current?.focus();
  };

  const reiniciar = () => {
    cancelar();
    setMensajes([]);
    setEntrada('');
    campo.current?.focus();
  };

  async function preguntar(texto: string, previos: MensajeAsistente[], reintento = false): Promise<void> {
    const pregunta: MensajeAsistente = { id: nuevoId(), role: 'user', content: texto };
    const respuesta: MensajeAsistente = { id: nuevoId(), role: 'assistant', content: '' };
    const conPregunta = [...previos, pregunta];
    setMensajes([...conPregunta, respuesta]);
    setEnCurso(true);
    setEstado(null);
    const c = new AbortController();
    ctrl.current = c;
    let sesionExpirada = false;
    try {
      await apiStream(
        '/asistente/chat',
        { messages: construirHistorial(conPregunta) },
        {
          signal: c.signal,
          onEvento: (e) => {
            if (e.tipo === 'delta') {
              setEstado(null);
              actualizar(respuesta.id, (m) => ({ ...m, content: m.content + String(e.datos.texto ?? '') }));
            } else if (e.tipo === 'status') {
              setEstado(String(e.datos.mensaje ?? 'Consultando…'));
            } else if (e.tipo === 'error') {
              if (e.datos.codigo === 'sesion_expirada' && !reintento) {
                sesionExpirada = true;
                return;
              }
              const ref =
                typeof e.datos.requestId === 'string' ? ` (ref. ${e.datos.requestId.slice(0, 8)})` : '';
              actualizar(respuesta.id, (m) => ({
                ...m,
                error: true,
                content: `${String(e.datos.mensaje ?? 'Ocurrió un error.')}${ref}`,
              }));
            }
          },
        },
      );
      if (sesionExpirada && !c.signal.aborted) {
        // El token venció mientras respondía: se renueva la sesión y se reenvía la misma pregunta una vez.
        if (await refreshSession()) return await preguntar(texto, previos, true);
        actualizar(respuesta.id, (m) => ({ ...m, error: true, content: mensajeErrorChat(401) }));
      }
      actualizar(respuesta.id, (m) =>
        m.content || m.error ? m : { ...m, error: true, content: 'No recibí respuesta. Intenta de nuevo.' },
      );
    } catch (e) {
      if (esCancelacion(e)) {
        setMensajes((ms) => ms.filter((m) => m.id !== respuesta.id || m.content));
        return;
      }
      const p = e instanceof ApiError ? e.problem : null;
      actualizar(respuesta.id, (m) => ({
        ...m,
        error: true,
        content: mensajeErrorChat(p?.status ?? 0, p?.retryAfter, p?.detail),
      }));
    } finally {
      if (ctrl.current === c) {
        ctrl.current = null;
        setEnCurso(false);
        setEstado(null);
      }
    }
  }

  const enviar = (texto?: string) => {
    const t = (texto ?? entrada).trim().slice(0, MAX_CARACTERES_PREGUNTA);
    if (!t || enCurso) return;
    setEntrada('');
    void preguntar(t, mensajes);
  };

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    enviar();
  };

  const alTeclear = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      enviar();
    }
  };

  return (
    <>
      {abierto && (
        <section
          id={idPanel}
          role="dialog"
          aria-modal="false"
          aria-labelledby={idTitulo}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              cerrar();
            }
          }}
          className="fixed bottom-20 right-4 z-40 flex h-[min(36rem,calc(100dvh-7rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-surface text-fg shadow-md"
        >
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Bot className="size-5 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 id={idTitulo} className="text-[15px] font-semibold leading-tight">
                Asistente de Lara
              </h2>
              <p className="text-[12px] text-fg-muted">Solo consulta, según los permisos de tu usuario.</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={reiniciar}
              disabled={!mensajes.length && !enCurso}
              aria-label="Reiniciar conversación"
              title="Reiniciar conversación"
            >
              <RotateCcw aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" onClick={cerrar} aria-label="Cerrar asistente" title="Cerrar">
              <X aria-hidden />
            </Button>
          </header>

          <div
            ref={lista}
            role="log"
            aria-live="polite"
            aria-busy={enCurso}
            aria-label="Conversación con el asistente"
            className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
          >
            {mensajes.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm">
                  Hola. Te explico cómo usar Lara y consulto la información que tu usuario puede ver. No hago
                  cambios en el sistema.
                </p>
                <p className="text-[12px] font-medium text-fg-muted">Prueba con:</p>
                <ul className="space-y-2">
                  {sugerencias.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => enviar(s)}
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-left text-[13px] text-fg transition-colors hover:bg-surface-2"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              mensajes.map((m) => <Burbuja key={m.id} mensaje={m} />)
            )}
          </div>

          {enCurso && (
            <div role="status" className="flex items-center gap-2 px-4 pb-1 text-[12px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              {estado ?? 'Escribiendo…'}
            </div>
          )}

          <form onSubmit={alEnviar} className="flex items-end gap-2 border-t border-border p-3">
            <label htmlFor={idCampo} className="sr-only">
              Escribe tu pregunta
            </label>
            <textarea
              ref={campo}
              id={idCampo}
              rows={2}
              maxLength={MAX_CARACTERES_PREGUNTA}
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={alTeclear}
              placeholder="Pregunta sobre Lara…"
              className="max-h-32 min-h-9 flex-1 resize-none rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!entrada.trim() || enCurso}
              aria-label="Enviar pregunta"
            >
              <Send aria-hidden />
            </Button>
          </form>
        </section>
      )}

      <button
        ref={lanzador}
        type="button"
        onClick={() => (abierto ? cerrar() : setAbierto(true))}
        aria-label={abierto ? 'Cerrar asistente' : 'Abrir asistente'}
        aria-expanded={abierto}
        aria-controls={abierto ? idPanel : undefined}
        className="fixed bottom-4 right-4 z-40 inline-flex size-12 items-center justify-center rounded-full bg-accent text-accent-fg shadow-md transition-colors hover:bg-accent-hover"
      >
        {abierto ? <X className="size-5" aria-hidden /> : <MessageCircle className="size-5" aria-hidden />}
      </button>
    </>
  );
}

function Burbuja({ mensaje }: { mensaje: MensajeAsistente }) {
  if (mensaje.role === 'user')
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-accent px-3 py-2 text-sm text-accent-fg">
          <span className="sr-only">Tú: </span>
          {mensaje.content}
        </p>
      </div>
    );
  if (mensaje.error)
    return (
      <div role="alert" className="max-w-[90%] rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
        {mensaje.content}
      </div>
    );
  if (!mensaje.content) return null;
  return (
    <div className="max-w-[90%] space-y-2 break-words rounded-lg bg-surface-2 px-3 py-2 text-sm text-fg">
      <span className="sr-only">Asistente: </span>
      {bloquesDeTexto(mensaje.content).map((b, i) =>
        b.tipo === 'p' ? (
          <p key={i} className="whitespace-pre-wrap">
            {b.texto}
          </p>
        ) : b.tipo === 'ul' ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.items.map((t, j) => (
              <li key={j}>{t}</li>
            ))}
          </ul>
        ) : (
          <ol key={i} className="list-decimal space-y-1 pl-5">
            {b.items.map((t, j) => (
              <li key={j}>{t}</li>
            ))}
          </ol>
        ),
      )}
    </div>
  );
}
