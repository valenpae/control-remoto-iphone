'use strict';
// Levanta el servidor sin ventana y con el motor simulado: sirve para probar la página del celular en un navegador.
// Cada orden que llegaría al motor se anota en tools/dry.log.
const path = require('path');
const fs = require('fs');
const { Remote } = require('../src/core');

const mem = { token: 'prueba-token-123' };
const store = { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } };
const logFile = path.join(__dirname, 'dry.log');
fs.writeFileSync(logFile, '');
const r = new Remote({
  webDir: path.join(__dirname, '..', 'web'),
  backendDir: path.join(__dirname, '..', 'backend'),
  store, port: 18800, version: '1.4.0', backendKind: 'dry', log: (s) => console.log(s),
});
// Actualización simulada: buscar → disponible → descarga → reinicio con la versión nueva.
let upd = { status: 'uptodate', latest: '', message: '' };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const set = (status, latest = '1.5.0') => { upd = { status, latest, message: '' }; r.pushUpdate(); };
r.updates = {
  state: () => upd,
  check: async () => { set('checking'); await wait(500); set('available'); },
  install: async () => { set('downloading'); await wait(500); set('ready'); await wait(500); await r.stop(true); r.version = '1.5.0'; upd.status = 'uptodate'; await r.start(); },
};
r.start().then(() => {
  const b = r.backend;
  const send = b.send.bind(b);
  b.send = (l) => { fs.appendFileSync(logFile, l + '\n'); send(l); };
  console.log('LISTO http://127.0.0.1:' + r.port + '/?t=' + r.token);
});
