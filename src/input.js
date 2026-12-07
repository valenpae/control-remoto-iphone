'use strict';
// Traduce lo que manda el celular a órdenes simples para el motor de entrada.
// Valida todo: el celular nunca arma líneas de comando a su gusto.
const NAMED = new Set([
  'enter', 'backspace', 'tab', 'escape', 'space', 'left', 'right', 'up', 'down',
  'home', 'end', 'pageup', 'pagedown', 'delete',
  'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
]);
const CHAR_KEY = /^[a-z0-9,.\-=/;'[\]\\`]$/;
const MODS = ['ctrl', 'shift', 'alt', 'meta'];
const MEDIA = new Set(['playpause', 'next', 'prev', 'volup', 'voldown', 'mute']);
const BUTTONS = new Set(['l', 'r', 'm']);

// Gestos del trackpad -> atajos de teclado del sistema.
const GESTURES = {
  mac: {
    swipeUp: ['up', ['ctrl']],            // Mission Control
    swipeDown: ['down', ['ctrl']],        // App Exposé
    swipeLeft: ['right', ['ctrl']],       // Escritorio siguiente
    swipeRight: ['left', ['ctrl']],       // Escritorio anterior
    zoomIn: ['=', ['meta']],
    zoomOut: ['-', ['meta']],
    tap3: ['d', ['ctrl', 'meta']],        // Buscar/definición
  },
  win: {
    swipeUp: ['tab', ['meta']],           // Vista de tareas
    swipeDown: ['d', ['meta']],           // Mostrar escritorio
    swipeLeft: ['right', ['ctrl', 'meta']],
    swipeRight: ['left', ['ctrl', 'meta']],
    zoomIn: ['=', ['ctrl']],
    zoomOut: ['-', ['ctrl']],
    tap3: ['s', ['meta']],                // Buscar
  },
};

const num = (v, lim) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-lim, Math.min(lim, n));
};
const f2 = (n) => (Math.round(n * 100) / 100).toString();

class InputRouter {
  /** @param {{backend:{send:(l:string)=>void}, os:'mac'|'win'|'other'}} o */
  constructor({ backend, os }) {
    this.backend = backend;
    this.os = os === 'mac' ? 'mac' : 'win';
    this.down = new Set(); // botones que quedaron apretados
  }

  keyLine(name, mods) {
    if (typeof name !== 'string') return null;
    if (!NAMED.has(name) && !CHAR_KEY.test(name)) return null;
    const list = Array.isArray(mods) ? MODS.filter((m) => mods.includes(m)) : [];
    return `k ${name} ${list.length ? list.join(',') : '-'}`;
  }

  handle(m) {
    const b = this.backend;
    switch (m.t) {
      case 'move': {
        const dx = num(m.dx, 3000);
        const dy = num(m.dy, 3000);
        if (dx || dy) b.send(`m ${f2(dx)} ${f2(dy)}`);
        break;
      }
      case 'down':
        if (BUTTONS.has(m.b)) { this.down.add(m.b); b.send(`d ${m.b}`); }
        break;
      case 'up':
        if (BUTTONS.has(m.b)) { this.down.delete(m.b); b.send(`u ${m.b}`); }
        break;
      case 'click':
        if (BUTTONS.has(m.b)) { b.send(`d ${m.b}`); b.send(`u ${m.b}`); }
        break;
      case 'scroll': {
        const dx = num(m.dx, 2000);
        const dy = num(m.dy, 2000);
        if (dx || dy) b.send(`s ${f2(dx)} ${f2(dy)}`);
        break;
      }
      case 'text': {
        if (typeof m.s !== 'string' || !m.s) break;
        const s = m.s.slice(0, 400);
        b.send('t ' + Buffer.from(s, 'utf8').toString('base64'));
        break;
      }
      case 'key': {
        const l = this.keyLine(m.k, m.m);
        if (l) b.send(l);
        break;
      }
      case 'media':
        if (MEDIA.has(m.k)) b.send(`media ${m.k}`);
        break;
      case 'gesture': {
        const g = GESTURES[this.os][m.g];
        if (g) b.send(this.keyLine(g[0], g[1]));
        break;
      }
      default:
        break;
    }
  }

  /** Suelta cualquier botón que haya quedado apretado (p. ej. si se corta la conexión arrastrando). */
  releaseAll() {
    for (const btn of this.down) this.backend.send(`u ${btn}`);
    this.down.clear();
  }
}

module.exports = { InputRouter, GESTURES };
