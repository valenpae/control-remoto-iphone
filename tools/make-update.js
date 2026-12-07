'use strict';
// Arma el paquete de actualización: update.zip (solo el contenido de la app, sin Electron ni node_modules) + update.json (huella).
// Uso: node tools/make-update.js <carpeta de salida>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');

const root = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'dist'));
fs.mkdirSync(outDir, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (process.env.UPDATE_VERSION) pkg.version = process.env.UPDATE_VERSION; // solo para pruebas
const SHELL = 1; // debe coincidir con main.js

const include = ['app-main.js', 'preload.js', 'ui', 'web', 'src', 'backend', 'assets/tray.png', 'assets/trayTemplate.png', 'assets/trayTemplate@2x.png', 'assets/icon-512.png'];
const skip = (rel) => rel.startsWith('backend/mac/') || rel.endsWith('.map');

const zip = new AdmZip();
const add = (rel) => {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) return;
  const st = fs.statSync(full);
  if (st.isDirectory()) { for (const f of fs.readdirSync(full)) add(path.posix.join(rel.replace(/\\/g, '/'), f)); return; }
  const posix = rel.replace(/\\/g, '/');
  if (skip(posix)) return;
  zip.addFile(posix, fs.readFileSync(full), '', (st.mode & 0o777) || 0o644);
};
include.forEach(add);
zip.addFile('version.json', Buffer.from(JSON.stringify({ version: pkg.version, shell: SHELL })));
const buf = zip.toBuffer();
fs.writeFileSync(path.join(outDir, 'update.zip'), buf);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
fs.writeFileSync(path.join(outDir, 'update.json'), JSON.stringify({ version: pkg.version, shell: SHELL, sha256, size: buf.length }, null, 2));
fs.writeFileSync(path.join(outDir, 'notas.md'),
  `Instalador para Mac (Intel y Apple Silicon): \`Control-Remoto-iPhone-Mac.dmg\`.\n\nSi ya tenés la app 1.1 o más nueva instalada, no hace falta bajar nada: ` +
  `ella busca y aplica esta actualización sola (botón *Actualizar y reiniciar*).\n`);
console.log(`update.zip ${(buf.length / 1024).toFixed(0)} KB, version ${pkg.version}, sha256 ${sha256.slice(0, 12)}…`);
