'use strict';
// Proceso auxiliar que realmente mueve el mouse y teclea.
//  - Mac: osascript (JavaScript para Automatización) con CoreGraphics: viene con macOS, no hay que instalar nada.
//  - Windows: PowerShell + SendInput.
//  - 'dry': solo anota lo que haría (pruebas).
// Se le habla por texto, una orden por línea (ver backend/mac.jxa.js y backend/win.ps1).
// El auxiliar contesta líneas como "ready", "pos X Y" o "err ...".
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');

class Backend extends EventEmitter {
  constructor({ kind, dir, log }) {
    super();
    this.kind = kind;
    this.dir = dir;
    this.log = log || (() => {});
    this.child = null;
    this.wanted = false;
    this.restarts = 0;
    this.ready = false;
    this.dry = [];
    this.partial = '';
    this.waiters = [];
  }

  start() {
    this.wanted = true;
    if (this.child) return;
    if (this.kind === 'dry') { this.ready = true; this.emit('ready'); return; }
    let cmd;
    let args;
    if (this.kind === 'mac') {
      const native = path.join(this.dir, 'rcinput');
      if (fs.existsSync(native)) {
        try { fs.chmodSync(native, 0o755); } catch { /* ya tiene permisos */ }
        cmd = native;
        args = [];
        this.engine = 'nativo';
      } else {
        cmd = '/usr/bin/osascript';
        args = ['-l', 'JavaScript', path.join(this.dir, 'mac.jxa.js')];
        this.engine = 'jxa';
      }
    } else {
      cmd = 'powershell.exe';
      args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(this.dir, 'win.ps1')];
    }
    this.ready = false;
    this.partial = '';
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => {
      const t = String(d).trim();
      if (t) this.log('[motor] ' + t);
    });
    child.stdout.on('data', (d) => this.onData(String(d)));
    child.on('error', (e) => this.log('No se pudo iniciar el motor de entrada: ' + e.message));
    child.on('exit', (code) => {
      if (this.child === child) { this.child = null; this.ready = false; }
      if (this.wanted && this.restarts < 5) {
        this.restarts++;
        this.log(`El motor de entrada se cerró (código ${code}); reiniciando...`);
        setTimeout(() => { if (this.wanted) this.start(); }, 500);
      }
    });
  }

  onData(chunk) {
    this.partial += chunk;
    let i;
    while ((i = this.partial.indexOf('\n')) >= 0) {
      const line = this.partial.slice(0, i).trim();
      this.partial = this.partial.slice(i + 1);
      if (!line) continue;
      if (line === 'ready') { this.ready = true; this.restarts = 0; this.emit('ready'); }
      this.waiters = this.waiters.filter((w) => {
        if (line.startsWith(w.prefix)) { clearTimeout(w.timer); w.resolve(line); return false; }
        return true;
      });
      this.emit('line', line);
    }
  }

  send(line) {
    if (this.kind === 'dry') {
      this.dry.push(line);
      if (this.dry.length > 500) this.dry.shift();
      return;
    }
    if (!this.child) return;
    try { this.child.stdin.write(line + '\n'); } catch { /* se reinicia solo */ }
  }

  /** Manda una orden y espera una respuesta que empiece con `prefix`. */
  request(line, prefix, ms = 3000) {
    return new Promise((resolve) => {
      if (this.kind === 'dry') return resolve(null);
      const w = { prefix, resolve, timer: null };
      w.timer = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== w);
        resolve(null);
      }, ms);
      this.waiters.push(w);
      this.send(line);
    });
  }

  stop() {
    this.wanted = false;
    this.restarts = 0;
    const c = this.child;
    this.child = null;
    this.ready = false;
    if (!c) return;
    try { c.stdin.end(); } catch { /* nada */ }
    setTimeout(() => { try { c.kill(); } catch { /* ya terminó */ } }, 300);
  }
}

module.exports = { Backend };
