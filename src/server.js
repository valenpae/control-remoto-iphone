'use strict';
// Servidor local: sirve la página del celular y recibe sus órdenes por WebSocket.
// Solo acepta conexiones que traen la clave (token) del enlace.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};
const PUBLIC_FILES = new Set(['/app.js', '/style.css', '/icon-180.png']);

const FORBIDDEN_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="font:16px -apple-system,sans-serif;background:#0d1015;color:#e8ecf2;padding:32px">
<h2>Falta la clave del enlace</h2>
<p>Abrí el enlace completo que muestra la app en la computadora (o escaneá el código QR con la cámara del celular).</p>`;

class RemoteServer extends EventEmitter {
  /**
   * @param {{webDir:string, token:string, port:number, onMessage:(msg:object, reply:(o:object)=>void)=>void,
   *          hello:()=>object}} opts
   */
  constructor(opts) {
    super();
    this.webDir = opts.webDir;
    this.token = opts.token;
    this.port = opts.port || 8787;
    this.onMessage = opts.onMessage;
    this.hello = opts.hello;
    this.client = null; // { ws, ua, since }
    this.http = null;
    this.wss = null;
    this.beat = null;
  }

  tokenOk(t) {
    if (typeof t !== 'string') return false;
    const a = Buffer.from(t);
    const b = Buffer.from(this.token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /** Abre el puerto (si está ocupado prueba los siguientes) y devuelve el puerto real. */
  listen() {
    return new Promise((resolve, reject) => {
      const first = this.port;
      const attempt = (port) => {
        const server = http.createServer((req, res) => this.handleHttp(req, res));
        server.once('error', (err) => {
          if (err.code === 'EADDRINUSE' && port < first + 9) attempt(port + 1);
          else reject(err);
        });
        server.listen(port, '0.0.0.0', () => {
          this.http = server;
          this.port = port;
          this.setupSockets();
          resolve(port);
        });
      };
      attempt(first);
    });
  }

  handleHttp(req, res) {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400);
      return res.end();
    }
    let p = url.pathname;
    if (p === '/' || p === '/index.html') {
      if (!this.tokenOk(url.searchParams.get('t'))) {
        res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(FORBIDDEN_HTML);
      }
      p = '/index.html';
    } else if (!PUBLIC_FILES.has(p)) {
      res.writeHead(404);
      return res.end('No encontrado');
    }
    const file = path.join(this.webDir, p);
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end('No encontrado');
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(data);
    });
  }

  setupSockets() {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 16 });
    this.http.on('upgrade', (req, socket, head) => {
      let url;
      try {
        url = new URL(req.url, 'http://localhost');
      } catch {
        return socket.destroy();
      }
      if (url.pathname !== '/ws' || !this.tokenOk(url.searchParams.get('t'))) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        return socket.destroy();
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, req));
    });
    // Detecta conexiones muertas (p. ej. el celular se bloqueó) para liberar el lugar.
    this.beat = setInterval(() => {
      if (!this.client) return;
      const ws = this.client.ws;
      if (ws.isAlive === false) return ws.terminate();
      ws.isAlive = false;
      try { ws.ping(); } catch { /* ya cerrada */ }
    }, 10000);
  }

  onConnection(ws, req) {
    try { req.socket.setNoDelay(true); } catch { /* nada */ }
    if (this.client) this.client.ws.close(4000, 'reemplazado');
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const ua = String(req.headers['user-agent'] || '');
    const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Celular';
    const me = { ws, device, since: Date.now() };
    this.client = me;
    const reply = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
    reply({ t: 'hello', ...this.hello() });
    this.emit('clients', this.clientInfo());

    ws.on('message', (data) => {
      ws.isAlive = true;
      let m;
      try { m = JSON.parse(data.toString()); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'ping') return reply({ t: 'pong' });
      try { this.onMessage(m, reply); } catch (e) { this.emit('error-msg', e); }
    });
    ws.on('close', () => {
      if (this.client === me) {
        this.client = null;
        this.emit('clients', this.clientInfo());
      }
    });
    ws.on('error', () => {});
  }

  /** Manda un aviso al celular conectado (si hay uno). */
  push(o) {
    const ws = this.client && this.client.ws;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
  }

  clientInfo() {
    return this.client ? { connected: true, device: this.client.device, since: this.client.since } : { connected: false };
  }

  close() {
    clearInterval(this.beat);
    if (this.client) { try { this.client.ws.close(1001, 'apagado'); } catch { /* nada */ } }
    this.client = null;
    if (this.wss) { for (const c of this.wss.clients) c.terminate(); this.wss.close(); }
    return new Promise((resolve) => {
      if (!this.http) return resolve();
      this.http.close(() => resolve());
      this.http.closeAllConnections?.();
    });
  }
}

module.exports = { RemoteServer };
