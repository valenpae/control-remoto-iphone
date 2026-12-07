'use strict';
// Arma assets/icon.icns a partir de los PNG (el formato .icns acepta PNG adentro). Sin herramientas de Mac.
const fs = require('fs');
const path = require('path');

const assets = path.join(__dirname, '..', 'assets');
const entries = [
  ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
  ['icp4', 16], ['icp5', 32], ['icp6', 64],
];
const chunks = [];
for (const [type, size] of entries) {
  const data = fs.readFileSync(path.join(assets, `icon-${size}.png`));
  const head = Buffer.alloc(8);
  head.write(type, 0, 4, 'ascii');
  head.writeUInt32BE(data.length + 8, 4);
  chunks.push(head, data);
}
const body = Buffer.concat(chunks);
const header = Buffer.alloc(8);
header.write('icns', 0, 4, 'ascii');
header.writeUInt32BE(body.length + 8, 4);
fs.writeFileSync(path.join(assets, 'icon.icns'), Buffer.concat([header, body]));
console.log('icon.icns listo (' + (body.length + 8) + ' bytes)');
