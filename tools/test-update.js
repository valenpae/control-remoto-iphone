'use strict';
// Prueba el sistema de actualización con un "GitHub falso" local: busca, descarga, verifica la huella, instala,
// y rechaza paquetes alterados. Uso: node tools/test-update.js <carpeta de trabajo>
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { Updater } = require('../src/updater');

const work = path.resolve(process.argv[2] || path.join(__dirname, '..', '.cache', 'upd-test'));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'OK   ' : 'FALLA') + ' ' + name + (extra ? ' — ' + extra : '')); if (!ok) fails++; };

execFileSync(process.execPath, [path.join(__dirname, 'make-update.js'), path.join(work, 'pkg')], { env: { ...process.env, UPDATE_VERSION: '9.9.9' }, stdio: 'inherit' });
const zip = fs.readFileSync(path.join(work, 'pkg', 'update.zip'));
const meta = fs.readFileSync(path.join(work, 'pkg', 'update.json'));
let serveZip = zip;
let serveMeta = meta;
const server = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${server.address().port}`;
  if (req.url === '/release') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ tag_name: 'v9.9.9', assets: [
      { name: 'update.zip', browser_download_url: base + '/update.zip' },
      { name: 'update.json', browser_download_url: base + '/update.json' }] }));
  }
  if (req.url === '/old') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ tag_name: 'v1.0.0', assets: [] }));
  }
  if (req.url === '/update.zip') return res.end(serveZip);
  if (req.url === '/update.json') return res.end(serveMeta);
  res.statusCode = 404; res.end();
});

server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = path.join(work, 'updates');
  const mk = (url, current = '1.1.0') => new Updater({ current, shell: 1, dir, url });

  let u = mk(base + '/old');
  await u.check();
  check('Versión igual o más vieja: "al día"', u.state().status === 'uptodate', JSON.stringify(u.state()));

  u = mk(base + '/release');
  await u.check();
  check('Detecta versión nueva 9.9.9', u.state().status === 'available' && u.state().latest === '9.9.9', JSON.stringify(u.state()));

  // Paquete alterado: la huella no coincide
  serveZip = Buffer.concat([zip, Buffer.from('x')]);
  check('Rechaza paquete alterado', (await u.install()) === false && u.state().status === 'error', u.state().message);
  check('No dejó nada instalado', !fs.existsSync(path.join(dir, 'current')));

  // Paquete bueno
  serveZip = zip;
  u = mk(base + '/release');
  await u.check();
  const ok = await u.install();
  check('Instala el paquete bueno', ok === true && u.state().status === 'ready', JSON.stringify(u.state()));
  const cur = path.join(dir, 'current');
  const ver = JSON.parse(fs.readFileSync(path.join(cur, 'version.json'), 'utf8'));
  check('Quedó version.json 9.9.9', ver.version === '9.9.9');
  check('Están los archivos de la app', ['app-main.js', 'preload.js', 'ui/index.html', 'web/app.js', 'src/core.js', 'backend/win.ps1'].every((f) => fs.existsSync(path.join(cur, f))));
  check('No lleva dependencias ni fuentes del motor nativo', !fs.existsSync(path.join(cur, 'node_modules')) && !fs.existsSync(path.join(cur, 'backend', 'mac')));

  // Paquete que requiere cáscara más nueva
  const AdmZip = require('adm-zip');
  const z = new AdmZip(zip);
  z.updateFile('version.json', Buffer.from(JSON.stringify({ version: '9.9.9', shell: 2 })));
  serveZip = z.toBuffer();
  serveMeta = Buffer.from(JSON.stringify({ version: '9.9.9', shell: 2 }));
  fs.rmSync(cur, { recursive: true, force: true });
  u = mk(base + '/release');
  await u.check();
  await u.install();
  check('Pide reinstalar si necesita cáscara nueva', u.state().status === 'needs-install', u.state().message);

  server.close();
  console.log(fails ? `\n${fails} prueba(s) fallaron` : '\nTodo bien');
  process.exit(fails ? 1 : 0);
});
