import { describe, expect, it } from 'vitest';
import { ROLES, puede, type Dominio } from '@empresa/shared/permissions';
import { crearLectorSSE, type EventoStream } from '../src/lib/api';
import {
  bloquesDeTexto,
  construirHistorial,
  mensajeErrorChat,
  sugerenciasPara,
  type MensajeAsistente,
} from '../src/lib/asistente';

describe('lector SSE', () => {
  it('arma eventos aunque lleguen partidos e ignora los latidos', () => {
    const ev: EventoStream[] = [];
    const l = crearLectorSSE((e) => ev.push(e));
    const cuerpo =
      ': ping\n\nevent: status\ndata: {"mensaje":"Consultando pedidos…"}\n\nevent: delta\ndata: {"texto":"Ho' +
      'la"}\n\nevent: delta\r\ndata: {"texto":" mundo"}\r\n\r\nevent: done\ndata: {}\n\n';
    for (let i = 0; i < cuerpo.length; i += 7) l.push(cuerpo.slice(i, i + 7));
    l.end();
    expect(ev.map((e) => e.tipo)).toEqual(['status', 'delta', 'delta', 'done']);
    expect(ev.filter((e) => e.tipo === 'delta').map((e) => e.datos.texto)).toEqual(['Hola', ' mundo']);
  });

  it('ignora datos que no son JSON', () => {
    const ev: EventoStream[] = [];
    const l = crearLectorSSE((e) => ev.push(e));
    l.push('event: delta\ndata: <script>\n\n');
    l.end();
    expect(ev).toEqual([]);
  });
});

describe('historial que se envía', () => {
  const m = (role: 'user' | 'assistant', content: string, error = false): MensajeAsistente => ({
    id: Math.random().toString(),
    role,
    content,
    error,
  });

  it('solo {role, content}, alternado y terminando en el usuario', () => {
    const h = construirHistorial([m('user', 'a'), m('assistant', 'b'), m('user', 'c')]);
    expect(h).toEqual([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
    ]);
    expect(Object.keys(h[0]!)).toEqual(['role', 'content']);
  });

  it('omite respuestas con error y deja la última de dos preguntas seguidas', () => {
    const h = construirHistorial([m('user', 'a'), m('assistant', 'falló', true), m('user', 'otra vez')]);
    expect(h).toEqual([{ role: 'user', content: 'otra vez' }]);
  });

  it('recorta a los últimos 10 y empieza por el usuario', () => {
    const ms = Array.from({ length: 15 }, (_, i) => m(i % 2 ? 'assistant' : 'user', `m${i}`));
    const h = construirHistorial(ms);
    expect(h.length).toBeLessThanOrEqual(10);
    expect(h[0]!.role).toBe('user');
    expect(h.at(-1)!.content).toBe('m14');
  });

  it('recorta las respuestas largas del asistente al límite del servidor', () => {
    const h = construirHistorial([m('user', 'a'), m('assistant', 'x'.repeat(5000)), m('user', 'b')]);
    expect(h[1]!.content).toHaveLength(4000);
  });
});

describe('sugerencias por rol', () => {
  const MODULO_DE: [RegExp, Dominio][] = [
    [/pedido|pago/i, 'ventas'],
    [/agotad|mínimo|transferencia|ajuste/i, 'inventarios'],
    [/órdenes de compra|recepción|pendientes por llegar/i, 'compras'],
    [/reporte/i, 'reportes'],
    [/auditoría|contraseña de un usuario/i, 'identidad'],
  ];

  it.each(ROLES)('%s: 2 o 3 preguntas, solo de módulos que puede ver', (rol) => {
    const s = sugerenciasPara(rol);
    expect(s.length).toBeGreaterThanOrEqual(2);
    expect(s.length).toBeLessThanOrEqual(3);
    for (const texto of s) {
      const d = MODULO_DE.find(([re]) => re.test(texto))?.[1];
      if (d) expect(puede(rol, d, 'leer'), `${rol}: ${texto}`).toBe(true);
    }
  });

  it('el vendedor no recibe sugerencias de inventario ni compras', () => {
    expect(sugerenciasPara('VENDEDOR').join(' ')).not.toMatch(/agotad|transferencia|órdenes de compra/i);
  });
});

describe('formato de respuestas', () => {
  it('párrafos y listas simples, sin markdown', () => {
    expect(bloquesDeTexto('**Pasos**:\n1. Abre Ventas\n2. Pulsa Confirmar\n\n- uno\n- dos\nFin')).toEqual([
      { tipo: 'p', texto: 'Pasos:' },
      { tipo: 'ol', items: ['Abre Ventas', 'Pulsa Confirmar'] },
      { tipo: 'ul', items: ['uno', 'dos'] },
      { tipo: 'p', texto: 'Fin' },
    ]);
  });

  it('el HTML queda como texto (React lo escapa) y no genera enlaces ni imágenes', () => {
    const b = bloquesDeTexto('<img src=x onerror=alert(1)> ![x](http://evil/x.png)');
    expect(b).toEqual([{ tipo: 'p', texto: '<img src=x onerror=alert(1)> ![x](http://evil/x.png)' }]);
  });

  it('mensajes de error del chat', () => {
    expect(mensajeErrorChat(429, 12)).toMatch(/12 segundos/);
    expect(mensajeErrorChat(503)).toBe('Asistente no disponible en este momento.');
    expect(mensajeErrorChat(401)).toMatch(/sesión/);
  });
});
