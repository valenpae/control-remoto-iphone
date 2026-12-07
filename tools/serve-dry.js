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
  store, port: 18800, backendKind: 'dry', log: (s) => console.log(s),
});
const origSend = null;
r.start().then(() => {
  const b = r.backend;
  const send = b.send.bind(b);
  b.send = (l) => { fs.appendFileSync(logFile, l + '\n'); send(l); };
  console.log('LISTO http://127.0.0.1:' + r.port + '/?t=' + r.token);
});
