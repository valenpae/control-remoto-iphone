'use strict';
// Prueba de punta a punta sin ventana: servidor + clave + protocolo + órdenes al motor.
// Uso: node tools/test-server.js [--real]   (con --real usa el motor de Windows de verdad)
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const { Remote } = require('../src/core');

const real = process.argv.includes('--real');
const mem = {};
const store = { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } };
const get = (url) => new Promise((resolve, reject) => http.get(url, { agent: false }, (r) => {
  let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => resolve({ status: r.statusCode, body: b }));
}).on('error', reject));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'OK   ' : 'FALLA') + ' ' + name + (extra ? ' — ' + extra : '')); if (!ok) fails++; };

(async () => {
  const r = new Remote({
    webDir: path.join(__dirname, '..', 'web'),
    backendDir: path.join(__dirname, '..', 'backend'),
    store, port: 18787, version: '1.0.0', backendKind: real ? 'win' : 'dry', log: () => {},
  });
  const asked = [];
  let upd = { status: 'available', latest: '9.9.9', message: '' };
  r.updates = { state: () => upd, check: () => asked.push('check'), install: () => asked.push('install') };
  await r.start();
  const base = `http://127.0.0.1:${r.port}`;
  const t = r.token;

  check('Página sin clave rechazada', (await get(base + '/')).status === 403);
  check('Página con clave mal puesta rechazada', (await get(base + '/?t=x' + t)).status === 403);
  const page = await get(`${base}/?t=${t}`);
  check('Página con clave sirve', page.status === 200 && page.body.includes('Control Remoto'));
  check('app.js público', (await get(base + '/app.js')).status === 200);
  check('Archivos fuera de la lista no se sirven', (await get(base + '/../main.js')).status === 404 && (await get(base + '/server.js')).status === 404);

  // WebSocket sin clave
  const bad = await new Promise((res) => { const w = new WebSocket(`ws://127.0.0.1:${r.port}/ws?t=nope`); w.on('error', () => res(true)); w.on('open', () => res(false)); w.on('unexpected-response', () => res(true)); });
  check('WebSocket sin clave rechazado', bad);

  const ws = new WebSocket(`ws://127.0.0.1:${r.port}/ws?t=${t}`, { headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' } });
  const hello = await new Promise((res) => ws.on('message', (d) => res(JSON.parse(d))));
  check('Saludo recibido', hello.t === 'hello' && hello.os === (real ? 'win' : 'win'), JSON.stringify(hello));
  check('Estado: iPhone conectado', r.state().client.connected && r.state().client.device === 'iPhone');

  if (real) {
    await new Promise((res) => { if (r.backend.ready) res(); else r.backend.once('ready', res); });
    const pos0 = await r.backend.request('pos', 'pos');
    ws.send(JSON.stringify({ t: 'move', dx: 50, dy: 20 }));
    await sleep(300);
    const pos1 = await r.backend.request('pos', 'pos');
    const a = pos0.split(' ').map(Number); const b = pos1.split(' ').map(Number);
    check('Mouse se movió (real)', b[1] - a[1] === 50 && b[2] - a[2] === 20, `${pos0} -> ${pos1}`);
    ws.send(JSON.stringify({ t: 'move', dx: -50, dy: -20 }));
    await sleep(300);
    const pos2 = await r.backend.request('pos', 'pos');
    check('Mouse volvió al lugar (real)', pos2 === pos0, pos2);
  } else {
    const send = (o) => ws.send(JSON.stringify(o));
    send({ t: 'move', dx: 3.14159, dy: -2 });
    send({ t: 'click', b: 'l' });
    send({ t: 'down', b: 'r' }); send({ t: 'up', b: 'r' });
    send({ t: 'scroll', dx: 0, dy: 12 });
    send({ t: 'text', s: 'Hola áñ' });
    send({ t: 'key', k: 'c', m: ['meta'] });
    send({ t: 'key', k: 'c; rm -rf', m: [] });          // inválida
    send({ t: 'key', k: 'enter', m: ['evil', 'ctrl'] }); // modificador inválido se descarta
    send({ t: 'media', k: 'playpause' });
    send({ t: 'media', k: 'hack' });
    send({ t: 'gesture', g: 'swipeUp' });
    send({ t: 'gesture', g: 'nope' });
    await sleep(300);
    const d = r.backend.dry;
    const want = ['m 3.14 -2', 'd l', 'u l', 'd r', 'u r', 's 0 12', 't ' + Buffer.from('Hola áñ').toString('base64'),
      'k c meta', 'k enter ctrl', 'media playpause', 'k tab meta'];
    check('Órdenes traducidas exactamente', JSON.stringify(d) === JSON.stringify(want), JSON.stringify(d));
    check('Nada peligroso llegó al motor', !d.some((l) => /rm|hack|evil/.test(l)));
  }

  // Actualizar desde el celular
  check('El saludo trae versión y actualización', hello.version === '1.0.0' && hello.update.status === 'available' && hello.update.latest === '9.9.9');
  const pushed = new Promise((res) => ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'update') res(m.update.status); }));
  for (const a of ['check', 'install', 'otra']) ws.send(JSON.stringify({ t: 'update', a }));
  upd = { status: 'downloading', latest: '9.9.9', message: '' };
  r.pushUpdate();
  check('El celular recibe el avance', (await pushed) === 'downloading');
  await sleep(200);
  check('El celular pide buscar e instalar, y nada más', asked.join() === 'check,install', asked.join());

  // Segundo celular reemplaza al primero
  const ws2 = new WebSocket(`ws://127.0.0.1:${r.port}/ws?t=${t}`);
  await new Promise((res) => ws2.on('open', res));
  const closed = await new Promise((res) => { if (ws.readyState === 3) res(true); else ws.on('close', () => res(true)); setTimeout(() => res(false), 1500); });
  check('Un solo celular a la vez (el nuevo reemplaza)', closed);

  // Botón apretado queda suelto si el celular se desconecta
  ws2.send(JSON.stringify({ t: 'down', b: 'l' }));
  await sleep(100);
  ws2.close();
  await sleep(300);
  if (!real) check('Soltó el botón al desconectar', r.backend.dry.slice(-1)[0] === 'u l', r.backend.dry.slice(-1)[0]);

  // Nueva clave invalida la anterior
  const oldT = r.token;
  await r.regenerateToken();
  check('Clave anterior ya no sirve', (await get(`http://127.0.0.1:${r.port}/?t=${oldT}`)).status === 403);
  check('Clave nueva sirve', (await get(`http://127.0.0.1:${r.port}/?t=${r.token}`)).status === 200);

  await r.stop();
  let down = false;
  try { await get(`http://127.0.0.1:${r.port}/`); } catch { down = true; }
  check('Apagar cierra el puerto', down);
  console.log(fails ? `\n${fails} prueba(s) fallaron` : '\nTodo bien');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
