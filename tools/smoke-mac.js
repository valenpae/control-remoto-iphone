'use strict';
// Prueba del motor de entrada de macOS (solo corre en una Mac). Usa el motor nativo (backend/rcinput) si existe; si no, el script JXA.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

if (process.platform !== 'darwin') { console.log('Solo para macOS'); process.exit(0); }

const dir = path.join(__dirname, '..', 'backend');
const native = path.join(dir, 'rcinput');
const useNative = fs.existsSync(native);
const child = useNative ? spawn(native, [], { stdio: ['pipe', 'pipe', 'pipe'] })
  : spawn('/usr/bin/osascript', ['-l', 'JavaScript', path.join(dir, 'mac.jxa.js')], { stdio: ['pipe', 'pipe', 'pipe'] });
console.log('Motor:', useNative ? 'nativo' : 'JXA');
const out = []; const err = [];
child.stdout.on('data', (d) => out.push(...String(d).split('\n').filter(Boolean)));
child.stderr.on('data', (d) => err.push(...String(d).split('\n').filter(Boolean)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (l) => child.stdin.write(l + '\n');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'OK   ' : 'FALLA') + ' ' + name + (extra ? ' — ' + extra : '')); if (!ok) fails++; };
const last = (prefix) => out.filter((l) => l.startsWith(prefix)).pop();
const x = (l) => parseFloat(l.split(' ')[1]);

(async () => {
  await sleep(useNative ? 800 : 4000);
  check('El motor arranca ("ready")', out.includes('ready'), JSON.stringify({ out, err }));
  send('ping'); await sleep(300);
  check('Responde a ping', out.includes('pong'));
  send('pos'); await sleep(300);
  const p1 = last('pos ');
  check('Lee la posición del mouse', !!p1, p1);

  // Movimiento: 120 órdenes de 1 px cada 8 ms (como un dedo moviéndose) -> 120 px, suave.
  const t0 = Date.now();
  for (let i = 0; i < 120; i++) { send('m 1 0'); await sleep(8); }
  const sendMs = Date.now() - t0;
  await sleep(300);
  send('pos'); await sleep(300);
  const p2 = last('pos ');
  const dx = p1 && p2 ? x(p2) - x(p1) : NaN;
  check('El puntero recorrió lo pedido (120 px ±2)', Math.abs(dx - 120) <= 2, `${p1} -> ${p2} (${dx} px en ${sendMs} ms)`);
  if (useNative) {
    send('stats'); await sleep(300);
    const st = parseInt((last('stats ') || 'stats 0').split(' ')[1], 10);
    check('Movimiento suavizado en muchos pasos chicos (≥ 120 eventos)', st >= 120, `${st} eventos para 120 órdenes`);
  }
  send('m -120 0'); await sleep(400);

  const n0 = err.length;
  for (const cmd of ['d l', 'u l', 'd r', 'u r', 's 0 10', 's 3 0', 'k a -', 'k c meta', 'k left shift,alt', 'k enter -', 'k f5 -', 'k = ctrl', 'k ; -', 'k up ctrl', 'k escape -', 'k right ctrl', 'k left ctrl']) { send(cmd); await sleep(120); }
  const txt = 't ' + Buffer.from('Hola áéñ ¿? €').toString('base64');
  for (const mode of ['cg', 'smart', 'paste']) { send('textmode ' + mode); await sleep(200); send(txt); await sleep(1500); }
  await sleep(300);
  check('Ninguna orden dio error', err.length === n0, JSON.stringify(err.slice(n0)));
  check('Cambio de modo de texto respondido', out.includes('textmode paste') && out.includes('textmode smart'));
  send('quit'); await sleep(500);
  child.kill();
  console.log('--- salida:', JSON.stringify(out));
  console.log('--- errores:', JSON.stringify(err));
  process.exit(fails ? 1 : 0);
})();
