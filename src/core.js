'use strict';
// Une todo: servidor + motor de entrada + enlaces. Lo usa la app de escritorio y también las pruebas sin ventana.
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { EventEmitter } = require('events');
const { RemoteServer } = require('./server');
const { Backend } = require('./backend');
const { InputRouter } = require('./input');

const newToken = () => crypto.randomBytes(12).toString('base64url');

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      out.push(a.address);
    }
  }
  // Primero las redes domésticas típicas.
  const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  return out.sort((a, b) => score(a) - score(b));
}

function macNames() {
  const get = (k) => {
    try { return execFileSync('/usr/sbin/scutil', ['--get', k], { encoding: 'utf8', timeout: 2000 }).trim(); } catch { return ''; }
  };
  return { local: get('LocalHostName'), computer: get('ComputerName') };
}

class Remote extends EventEmitter {
  /**
   * @param {{webDir:string, backendDir:string, store:{get:(k:string,d?:any)=>any,set:(k:string,v:any)=>void},
   *          backendKind?:'mac'|'win'|'dry', log?:(s:string)=>void, port?:number}} o
   */
  constructor(o) {
    super();
    this.webDir = o.webDir;
    this.backendDir = o.backendDir;
    this.store = o.store;
    this.version = o.version || '';
    this.updates = null; // { state, check, install }: lo pone la app; deja actualizar desde el celular
    this.logFn = o.log || (() => {});
    this.basePort = o.port || this.store.get('port', 8787);
    this.kind = o.backendKind || (process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'dry');
    this.token = this.store.get('token') || null;
    if (!this.token) { this.token = newToken(); this.store.set('token', this.token); }
    this.isOn = false;
    this.server = null;
    this.backend = null;
    this.router = null;
    this.port = this.basePort;
    this.client = { connected: false };
    this.error = '';
    this.logs = [];
    let names = { local: '', computer: '' };
    if (process.platform === 'darwin') names = macNames();
    this.hostLabel = names.computer || os.hostname().replace(/\.local$/, '');
    this.localName = (names.local || os.hostname().replace(/\.local$/, '')).replace(/\s+/g, '-');
  }

  log(s) {
    const line = `${new Date().toLocaleTimeString('es-AR')} ${s}`;
    this.logs.push(line);
    if (this.logs.length > 80) this.logs.shift();
    this.logFn(line);
    this.emit('state', this.state());
  }

  hello() {
    return { os: this.kind === 'mac' ? 'mac' : 'win', name: this.hostLabel, v: 1, version: this.version, update: this.updateInfo() };
  }

  updateInfo() {
    const u = this.updates && this.updates.state();
    return u ? { status: u.status, latest: u.latest, message: u.message } : null;
  }

  /** Avisa al celular cómo va la actualización. */
  pushUpdate() { this.server?.push({ t: 'update', update: this.updateInfo() }); }

  onPhone(m, reply) {
    if (m.t !== 'update') return this.router.handle(m, reply);
    if (!this.updates) return;
    if (m.a === 'install') this.updates.install();
    else if (m.a === 'check') this.updates.check();
  }

  async start() {
    if (this.isOn) return;
    this.error = '';
    try {
      this.backend = new Backend({ kind: this.kind, dir: this.backendDir, log: (s) => this.log(s) });
      this.router = new InputRouter({ backend: this.backend, os: this.kind });
      this.backend.on('ready', () => {
        const mode = this.store.get('textMode');
        if (this.kind === 'mac' && mode) this.backend.send('textmode ' + mode);
      });
      this.backend.start();
      this.server = new RemoteServer({
        webDir: this.webDir,
        token: this.token,
        port: this.basePort,
        hello: () => this.hello(),
        onMessage: (m, reply) => this.onPhone(m, reply),
      });
      this.server.on('clients', (info) => {
        this.client = info;
        if (!info.connected) this.router.releaseAll();
        this.log(info.connected ? `${info.device} conectado` : 'Celular desconectado');
      });
      this.port = await this.server.listen();
      this.isOn = true;
      this.store.set('enabled', true);
      this.log(`Encendido en el puerto ${this.port}`);
    } catch (e) {
      this.error = e.code === 'EADDRINUSE' ? 'El puerto está ocupado por otro programa.' : String(e.message || e);
      await this.stop(true);
      this.log('No se pudo encender: ' + this.error);
    }
    this.emit('state', this.state());
  }

  async stop(silent) {
    const server = this.server;
    const backend = this.backend;
    this.server = null;
    this.backend = null;
    this.router?.releaseAll();
    this.router = null;
    this.isOn = false;
    this.client = { connected: false };
    if (!silent) this.store.set('enabled', false);
    backend?.stop();
    if (server) await server.close();
    if (!silent) this.log('Apagado');
    this.emit('state', this.state());
  }

  async regenerateToken() {
    const was = this.isOn;
    if (was) await this.stop(true);
    this.token = newToken();
    this.store.set('token', this.token);
    if (was) await this.start();
    this.log('Se generó un enlace nuevo; el anterior ya no sirve');
    this.emit('state', this.state());
  }

  links() {
    const ips = lanAddresses();
    const q = `/?t=${this.token}`;
    const ipLink = ips[0] ? `http://${ips[0]}:${this.port}${q}` : '';
    const localLink = `http://${this.localName}.local:${this.port}${q}`;
    // En Mac el nombre .local es estable (no cambia con el router). En Windows la IP es más segura.
    return this.kind === 'mac'
      ? { main: localLink, alt: ipLink }
      : { main: ipLink || localLink, alt: ipLink ? localLink : '' };
  }

  state() {
    return {
      on: this.isOn,
      port: this.port,
      links: this.isOn ? this.links() : { main: '', alt: '' },
      client: this.client,
      error: this.error,
      host: this.hostLabel,
      platform: this.kind,
      logs: this.logs.slice(-30),
    };
  }
}

module.exports = { Remote, lanAddresses };
