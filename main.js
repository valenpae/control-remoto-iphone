'use strict';
// Arranque mínimo ("cáscara"). Casi nunca cambia: elige qué copia del programa cargar.
// Si hay una actualización descargada (carpeta de datos del usuario) y es más nueva, carga esa; si no, la incluida en la app.
// Si la actualización falla al arrancar 3 veces seguidas, se descarta y se vuelve a la versión incluida.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const Module = require('module');

if (process.env.CR_USER_DATA) app.setPath('userData', process.env.CR_USER_DATA); // solo para pruebas
const SHELL = 1; // sube solo cuando una actualización necesita una cáscara nueva (hay que reinstalar)
const base = __dirname;
Module.globalPaths.push(path.join(base, 'node_modules')); // las copias actualizadas usan las mismas dependencias

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function newer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function updateDir() { return path.join(app.getPath('userData'), 'updates', 'current'); }

function pickRoot() {
  try {
    const dir = updateDir();
    const v = readJson(path.join(dir, 'version.json'));
    if (!v || !fs.existsSync(path.join(dir, 'app-main.js'))) return base;
    if ((v.shell || 1) > SHELL || !newer(v.version, app.getVersion())) return base;
    const triesFile = path.join(dir, 'tries');
    const tries = Number(fs.existsSync(triesFile) ? fs.readFileSync(triesFile, 'utf8') : 0) || 0;
    if (tries >= 3) { fs.rmSync(dir, { recursive: true, force: true }); return base; }
    fs.writeFileSync(triesFile, String(tries + 1));
    return dir;
  } catch { return base; }
}

let root = pickRoot();
global.__CR = { root, base, shell: SHELL, updateDir };
try {
  require(path.join(root, 'app-main.js'));
} catch (e) {
  console.error('La versión actualizada falló, vuelvo a la incluida:', e);
  if (root !== base) {
    try { fs.rmSync(updateDir(), { recursive: true, force: true }); } catch { /* nada */ }
    root = base;
    global.__CR.root = base;
    require(path.join(base, 'app-main.js'));
  } else { throw e; }
}
