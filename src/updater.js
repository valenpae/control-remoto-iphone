'use strict';
// Actualizaciones: busca la última versión publicada en GitHub, la descarga (un zip chico con el contenido de la app),
// verifica su huella SHA-256 y la deja en la carpeta de datos. La próxima vez que arranque, la cáscara (main.js) la carga.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const AdmZip = require('adm-zip');

const REPO = 'valenpae/control-remoto-iphone';
const UA = { 'User-Agent': 'control-remoto-iphone-updater', Accept: 'application/vnd.github+json' };

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

class Updater extends EventEmitter {
  /** @param {{current:string, shell:number, dir:string, url?:string, log?:(s:string)=>void}} o */
  constructor(o) {
    super();
    this.current = o.current;
    this.shell = o.shell;
    this.dir = o.dir; // .../updates
    this.failed = o.failed || '';
    this.url = o.url || `https://api.github.com/repos/${REPO}/releases/latest`;
    this.logFn = o.log || (() => {});
    this.s = { status: 'idle', current: this.current, latest: '', message: '' };
    this.release = null;
    this.busy = false;
  }

  state() { return { ...this.s }; }
  set(patch) { this.s = { ...this.s, ...patch }; this.emit('state', this.state()); }

  async getJson(url) {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  async check() {
    if (this.busy) return this.state();
    this.busy = true;
    this.set({ status: 'checking', message: '' });
    try {
      const rel = await this.getJson(this.url);
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      const asset = (name) => (rel.assets || []).find((a) => a.name === name);
      if (!latest) throw new Error('respuesta inesperada');
      if (latest === this.failed) {
        this.release = null;
        this.set({ status: 'error', latest, message: `La versión ${latest} no pudo arrancar en este equipo. Instalala bajando el instalador.` });
      } else if (newer(latest, this.current) && asset('update.zip') && asset('update.json')) {
        this.release = rel;
        this.set({ status: 'available', latest, message: '' });
      } else {
        this.release = null;
        this.set({ status: 'uptodate', latest, message: '' });
      }
    } catch (e) {
      const msg = /HTTP 404/.test(String(e.message)) ? 'No se pudo consultar (el repositorio es privado o no hay versiones).' : 'No se pudo buscar: ' + (e.message || e);
      this.set({ status: 'error', message: msg });
    }
    this.busy = false;
    return this.state();
  }

  /** Descarga e instala (deja lista para el próximo arranque). Devuelve true si hay que reiniciar. */
  async install() {
    if (this.busy || !this.release) return false;
    this.busy = true;
    try {
      this.set({ status: 'downloading', message: '' });
      const rel = this.release;
      const find = (name) => rel.assets.find((a) => a.name === name);
      const meta = await this.getJson(find('update.json').browser_download_url);
      if ((meta.shell || 1) > this.shell) {
        this.set({ status: 'needs-install', message: 'Esta versión necesita reinstalar la app con el instalador nuevo.' });
        this.busy = false;
        return false;
      }
      const r = await fetch(find('update.zip').browser_download_url, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (meta.sha256 && sha !== String(meta.sha256).toLowerCase()) throw new Error('la huella del archivo no coincide');

      const staging = path.join(this.dir, 'staging');
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging, { recursive: true });
      const zip = new AdmZip(buf);
      for (const e of zip.getEntries()) {
        const name = e.entryName.replace(/\\/g, '/');
        if (name.startsWith('/') || name.split('/').includes('..') || /^[a-zA-Z]:/.test(name)) throw new Error('archivo no válido en el paquete');
        const target = path.join(staging, name);
        if (e.isDirectory) { fs.mkdirSync(target, { recursive: true }); continue; }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, e.getData());
        if (name === 'backend/rcinput') fs.chmodSync(target, 0o755);
      }
      const ver = JSON.parse(fs.readFileSync(path.join(staging, 'version.json'), 'utf8'));
      if (!fs.existsSync(path.join(staging, 'app-main.js')) || ver.version !== (meta.version || ver.version)) throw new Error('paquete incompleto');
      const current = path.join(this.dir, 'current');
      fs.rmSync(current, { recursive: true, force: true });
      fs.renameSync(staging, current);
      fs.writeFileSync(path.join(current, 'tries'), '0');
      this.set({ status: 'ready', latest: ver.version, message: 'Lista. Reiniciando…' });
      this.logFn(`Actualización ${ver.version} instalada`);
      this.busy = false;
      return true;
    } catch (e) {
      this.set({ status: 'error', message: 'No se pudo actualizar: ' + (e.message || e) });
      this.busy = false;
      return false;
    }
  }
}

/** La llama la app una vez que arrancó bien: borra el contador de intentos de la copia actualizada. */
function markBootOk(root, base) {
  if (root === base) return;
  try { fs.writeFileSync(path.join(root, 'tries'), '0'); } catch { /* nada */ }
}

module.exports = { Updater, markBootOk, newer };
