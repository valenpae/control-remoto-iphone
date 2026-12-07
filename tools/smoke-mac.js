'use strict';
// Prueba del motor de entrada de macOS (solo corre en una Mac): arranca backend/mac.jxa.js y le manda órdenes.
// Falla si el motor no arranca o responde con errores de sintaxis / de puente con Objective-C.
const { spawn } = require('child_process');
const path = require('path');

if (process.platform !== 'darwin') { console.log('Solo para macOS'); process.exit(0); }

const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', path.join(__dirname, '..', 'backend', 'mac.jxa.js')], { stdio: ['pipe', 'pipe', 'pipe'] });
const out = []; const err = [];
child.stdout.on('data', (d) => out.push(...String(d).split('\n').filter(Boolean)));
child.stderr.on('data', (d) => err.push(...String(d).split('\n').filter(Boolean)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (l) => child.stdin.write(l + '\n');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'OK   ' : 'FALLA') + ' ' + name + (extra ? ' — ' + extra : '')); if (!ok) fails++; };

(async () => {
  await sleep(4000);
  check('El motor arranca ("ready")', out.includes('ready'), JSON.stringify({ out, err }));
  send('ping'); await sleep(400);
  check('Responde a ping', out.includes('pong'));
  send('pos'); await sleep(500);
  const p1 = out.filter((l) => l.startsWith('pos ')).pop();
  check('Lee la posición del mouse', !!p1, p1);
  const n0 = err.length;
  send('m 25 0'); send('m 25 0'); await sleep(500);
  send('pos'); await sleep(500);
  const p2 = out.filter((l) => l.startsWith('pos ')).pop();
  const moved = p1 && p2 && Math.abs(parseFloat(p2.split(' ')[1]) - parseFloat(p1.split(' ')[1])) > 20;
  console.log((moved ? 'OK   ' : 'AVISO') + ' El puntero se movió: ' + p1 + ' -> ' + p2 + (moved ? '' : ' (puede faltar el permiso de Accesibilidad)'));
  send('m -50 0'); await sleep(300);
  for (const cmd of ['d l', 'u l', 's 0 10', 's 3 0', 'k a -', 'k c meta', 'k left shift,alt', 'k enter -', 'k f5 -', 'k = ctrl', 'k ; -']) { send(cmd); await sleep(80); }
  send('t ' + Buffer.from('Hola áéñ ¿? €').toString('base64')); await sleep(800);
  const txt = 't ' + Buffer.from('Hola áéñ ¿? €').toString('base64');
  for (const mode of ['paste', 'ns', 'se', 'smart']) { send('textmode ' + mode); await sleep(300); send(txt); await sleep(900); }
  send('textmode cg'); await sleep(300);
  await sleep(500);
  check('Ninguna orden dio error', err.length === n0, JSON.stringify(err.slice(n0)));
  check('Línea "textmode" respondida', out.includes('textmode cg') && out.includes('textmode paste'));
  send('quit'); await sleep(500);
  child.kill();
  console.log('--- salida:', JSON.stringify(out));
  console.log('--- errores:', JSON.stringify(err));
  process.exit(fails ? 1 : 0);
})();
