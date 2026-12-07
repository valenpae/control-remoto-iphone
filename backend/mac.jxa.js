// Motor de entrada de macOS (JavaScript para Automatización, se ejecuta con: osascript -l JavaScript mac.jxa.js).
// Lee órdenes por la entrada estándar (una por línea) y las ejecuta con CoreGraphics.
// Órdenes: m dx dy | d b | u b | s dx dy | k nombre mods | t base64 | media nombre | pos | textmode cg|se | quit
// Necesita el permiso de Accesibilidad para la app que lo lanza.
ObjC.import('Foundation');
ObjC.import('CoreGraphics');
ObjC.import('AppKit');
ObjC.import('stdlib');

var KEYS = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23, '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29,
  ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44,
  n: 45, m: 46, '.': 47, '`': 50,
  enter: 36, tab: 48, space: 49, backspace: 51, escape: 53,
  left: 123, right: 124, down: 125, up: 126,
  home: 115, end: 119, pageup: 116, pagedown: 121, 'delete': 117,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111
};
var FLAGS = { shift: 0x20000, ctrl: 0x40000, alt: 0x80000, meta: 0x100000 };
var MEDIA = { volup: 0, voldown: 1, mute: 7, playpause: 16, next: 17, prev: 18 };
var BTN = { l: 0, r: 1, m: 2 };
var DOWN_T = { l: 1, r: 3, m: 25 };
var UP_T = { l: 2, r: 4, m: 26 };
var DRAG_T = { l: 6, r: 7, m: 27 };

var held = null;          // botón apretado ('l', 'r', 'm') o null
var lastDown = { t: 0, b: '', x: 0, y: 0, n: 0 };
var clickN = 1;
var textMode = 'smart'; // smart: letras con teclas y el resto pegando | ns | paste | se | cg
var bounds = null, boundsAt = 0;

function out(s) {
  $.NSFileHandle.fileHandleWithStandardOutput.writeData($(s + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
}
function err(s) { console.log('err ' + s); }
function num(v) { return (typeof v === 'function') ? v() : v; }
function point(x, y) { return (typeof $.CGPointMake === 'function') ? $.CGPointMake(x, y) : { x: x, y: y }; }
function post(ev) { $.CGEventPost(0, ev); }

function curPos() {
  var e = $.CGEventCreate(null);
  var p = $.CGEventGetLocation(e);
  return { x: p.x, y: p.y };
}

function screenBounds() {
  var now = Date.now();
  if (bounds && now - boundsAt < 3000) return bounds;
  var list = $.NSScreen.screens;
  var n = num(list.count);
  var H = list.objectAtIndex(0).frame.size.height;
  var b = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 };
  for (var i = 0; i < n; i++) {
    var f = list.objectAtIndex(i).frame;
    b.l = Math.min(b.l, f.origin.x);
    b.r = Math.max(b.r, f.origin.x + f.size.width);
    b.t = Math.min(b.t, H - (f.origin.y + f.size.height));
    b.b = Math.max(b.b, H - f.origin.y);
  }
  bounds = b; boundsAt = now;
  return b;
}

function move(dx, dy) {
  var p = curPos();
  var nx = p.x + dx, ny = p.y + dy;
  try {
    var b = screenBounds();
    nx = Math.max(b.l, Math.min(b.r - 1, nx));
    ny = Math.max(b.t, Math.min(b.b - 1, ny));
  } catch (e) { /* sin límites */ }
  var type = held === null ? 5 : DRAG_T[held];
  var btn = held === null ? 0 : BTN[held];
  var ev = $.CGEventCreateMouseEvent(null, type, point(nx, ny), btn);
  $.CGEventSetIntegerValueField(ev, 4, Math.round(dx));
  $.CGEventSetIntegerValueField(ev, 5, Math.round(dy));
  post(ev);
}

function button(b, isDown) {
  var p = curPos();
  if (isDown) {
    var now = Date.now();
    if (lastDown.b === b && now - lastDown.t < 450 && Math.abs(p.x - lastDown.x) < 6 && Math.abs(p.y - lastDown.y) < 6) clickN = lastDown.n + 1;
    else clickN = 1;
    lastDown = { t: now, b: b, x: p.x, y: p.y, n: clickN };
    held = b;
  } else {
    held = null;
  }
  var ev = $.CGEventCreateMouseEvent(null, isDown ? DOWN_T[b] : UP_T[b], point(p.x, p.y), BTN[b]);
  $.CGEventSetIntegerValueField(ev, 1, clickN);
  post(ev);
}

function scroll(dx, dy) {
  // Misma convención que el celular: positivo = el contenido baja / va a la derecha.
  var ev = $.CGEventCreateScrollWheelEvent2(null, 0, 2, Math.round(dy), Math.round(dx), 0);
  post(ev);
}

function key(name, mods) {
  var code = KEYS[name];
  if (code === undefined) throw new Error('tecla desconocida ' + name);
  var flags = 0;
  for (var i = 0; i < mods.length; i++) if (FLAGS[mods[i]]) flags |= FLAGS[mods[i]];
  if (name === 'left' || name === 'right' || name === 'up' || name === 'down') flags |= 0x800000 | 0x200000;
  else if (name === 'home' || name === 'end' || name === 'pageup' || name === 'pagedown' || name === 'delete') flags |= 0x800000;
  var d = $.CGEventCreateKeyboardEvent(null, code, true);
  $.CGEventSetFlags(d, flags);
  post(d);
  var u = $.CGEventCreateKeyboardEvent(null, code, false);
  $.CGEventSetFlags(u, flags);
  post(u);
}

function media(name) {
  var k = MEDIA[name];
  if (k === undefined) throw new Error('multimedia desconocido ' + name);
  var states = [0xa, 0xb];
  for (var i = 0; i < 2; i++) {
    var st = states[i];
    var ev = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
      14, { x: 0, y: 0 }, st << 8, 0, 0, null, 8, (k << 16) | (st << 8), -1);
    $.CGEventPost(0, ev.CGEvent);
  }
}

function typeCG(s) {
  for (var i = 0; i < s.length; i += 16) {
    var chunk = s.substr(i, 16);
    var d = $.CGEventCreateKeyboardEvent(null, 0, true);
    $.CGEventKeyboardSetUnicodeString(d, chunk.length, chunk);
    post(d);
    var u = $.CGEventCreateKeyboardEvent(null, 0, false);
    $.CGEventKeyboardSetUnicodeString(u, chunk.length, chunk);
    post(u);
  }
}
function typeSE(s) {
  Application('System Events').keystroke(s);
}
// Pega el texto con Cmd+V y devuelve el portapapeles anterior (si era texto).
function typePaste(s) {
  var pb = $.NSPasteboard.generalPasteboard;
  var prev = pb.stringForType($.NSPasteboardTypeString);
  var prevStr = prev ? ObjC.unwrap(prev) : null;
  pb.clearContents; // en JXA los métodos sin argumentos se ejecutan al nombrarlos
  pb.setStringForType($(s), $.NSPasteboardTypeString);
  key('v', ['meta']);
  $.NSThread.sleepForTimeInterval(0.3);
  if (prevStr !== null) {
    pb.clearContents; // en JXA los métodos sin argumentos se ejecutan al nombrarlos
    pb.setStringForType($(prevStr), $.NSPasteboardTypeString);
  }
}
// Teclea con eventos de AppKit que llevan el carácter ya armado (no depende de la distribución del teclado).
function typeNS(s) {
  var chars = Array.from(s);
  for (var i = 0; i < chars.length; i++) {
    var ch = chars[i];
    for (var d = 0; d < 2; d++) {
      var ev = $.NSEvent.keyEventWithTypeLocationModifierFlagsTimestampWindowNumberContextCharactersCharactersIgnoringModifiersIsARepeatKeyCode(
        d === 0 ? 10 : 11, { x: 0, y: 0 }, 0, 0, 0, null, ch, ch, false, 0);
      $.CGEventPost(0, ev.CGEvent);
    }
  }
}
// Letras, números y espacio con teclas reales; lo demás (tildes, símbolos, ñ, €) pegando.
function typeSmart(s) {
  var chars = Array.from(s);
  var run = '';
  for (var i = 0; i < chars.length; i++) {
    var ch = chars[i];
    var simple = /^[a-zA-Z0-9 ]$/.test(ch);
    if (simple) {
      if (run) { typePaste(run); run = ''; }
      if (ch === ' ') key('space', []);
      else if (/[A-Z]/.test(ch)) key(ch.toLowerCase(), ['shift']);
      else key(ch, []);
    } else run += ch;
  }
  if (run) typePaste(run);
}
function text(b64) {
  var data = $.NSData.alloc.initWithBase64EncodedStringOptions(b64, 0);
  var s = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
  if (!s) return;
  try {
    if (textMode === 'se') typeSE(s);
    else if (textMode === 'paste') typePaste(s);
    else if (textMode === 'ns') typeNS(s);
    else if (textMode === 'cg') typeCG(s);
    else typeSmart(s);
  } catch (e) {
    err('texto (' + textMode + ') falló: ' + e);
  }
}
function handle(line) {
  var p = line.split(' ');
  switch (p[0]) {
    case 'm': move(parseFloat(p[1]), parseFloat(p[2])); break;
    case 'd': button(p[1], true); break;
    case 'u': button(p[1], false); break;
    case 's': scroll(parseFloat(p[1]), parseFloat(p[2])); break;
    case 'k': key(p[1], p[2] === '-' ? [] : p[2].split(',')); break;
    case 't': text(p[1]); break;
    case 'media': media(p[1]); break;
    case 'textmode': textMode = ['cg', 'paste', 'se', 'smart', 'ns'].indexOf(p[1]) >= 0 ? p[1] : 'smart'; out('textmode ' + textMode); break;
    case 'pos': var q = curPos(); out('pos ' + q.x.toFixed(1) + ' ' + q.y.toFixed(1)); break;
    case 'ping': out('pong'); break;
    case 'quit': $.exit(0); break;
  }
}

out('ready');
var stdin = $.NSFileHandle.fileHandleWithStandardInput;
var buf = '';
while (true) {
  var data = stdin.availableData;
  if (num(data.length) === 0) break;
  var chunk = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
  if (!chunk) continue;
  buf += chunk;
  var idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    var line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try { handle(line); } catch (e) { err(line.slice(0, 40) + ' :: ' + e); }
  }
}
