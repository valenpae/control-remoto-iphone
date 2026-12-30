'use strict';
// Recorrido real de "Actualizar y reiniciar": abre una app ya instalada, le ofrece un paquete desde un GitHub falso,
// toca el botón, espera el reinicio y mira qué versión quedó. Después la cierra y la abre otra vez.
// Uso: node tools/test-actualizar.js <carpeta con update.zip y update.json> <versión esperada al final> <programa> [argumentos]
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const [pkg, expected, bin, ...args] = process.argv.slice(2);
const PORT = 9300 + (process.pid % 600);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-upd-'));
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ enabled: false }));
const meta = JSON.parse(fs.readFileSync(path.join(pkg, 'update.json'), 'utf8'));

const server = http.createServer((req, res) => {
  const b = `http://127.0.0.1:${server.address().port}`;
  if (req.url !== '/release') return res.end(fs.readFileSync(path.join(pkg, path.basename(req.url))));
  return res.end(JSON.stringify({ tag_name: 'v' + meta.version, assets: ['update.zip', 'update.json'].map((name) => ({ name, browser_download_url: `${b}/${name}` })) }));
});
async function cdp(url, method, params) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  ws.send(JSON.stringify({ id: 1, method, params }));
  const m = await Promise.race([new Promise((ok) => ws.on('message', (d) => { const j = JSON.parse(d); if (j.id === 1) ok(j); })), sleep(8000).then(() => { throw new Error('sin respuesta'); })]);
  ws.close();
  return m.result;
}
const get = async (p) => (await fetch(`http://127.0.0.1:${PORT}/json${p}`, { signal: AbortSignal.timeout(3000) })).json();
async function page(expression) {
  const t = (await get('/list')).find((x) => x.type === 'page');
  return (await cdp(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
}
const pid = async () => (await cdp((await get('/version')).webSocketDebuggerUrl, 'SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'browser').id;
async function until(what, fn, secs = 45) {
  for (const end = Date.now() + secs * 1000; Date.now() < end; await sleep(500)) { try { const v = await fn(); if (v) return v; } catch { /* todavía no */ } }
  throw new Error('No pasó a tiempo: ' + what);
}
const open = () => spawn(bin, [...args, `--remote-debugging-port=${PORT}`], { env: { ...process.env, CR_USER_DATA: data, CR_UPDATE_URL: `http://127.0.0.1:${server.address().port}/release` }, stdio: 'inherit' });
const version = () => page('window.api.state().then((s) => s.version)');

server.listen(0, '127.0.0.1', async () => {
  let last = 0, code = 1;
  try {
    open();
    const before = await until('que abra la app', version);
    const p1 = last = await until('el proceso', pid);
    console.log(`Abierta: ${before}. Se le ofrece ${meta.version}.`);
    await page('window.api.updateCheck()');
    await until('que ofrezca la actualización', () => page("window.api.state().then((s) => s.update.status === 'available')"));
    page('window.api.updateInstall()').catch(() => {});
    last = await until('el reinicio', async () => { const p = await pid(); return p !== p1 && p; });
    const after = await until('que vuelva a abrir', version);
    console.log(`Después de reiniciar: ${after}`);
    process.kill(last, 'SIGKILL'); await sleep(2500);
    open();
    const again = await until('que abra otra vez', version);
    last = await pid();
    console.log(`Cerrada y abierta otra vez: ${again}`);
    code = after === expected && again === expected ? 0 : 1;
    console.log(code ? `FALLA: se esperaba ${expected}` : 'OK');
  } catch (e) { console.log('FALLA: ' + e.message); }
  try { process.kill(last, 'SIGKILL'); } catch { /* ya cerrada */ }
  process.exit(code);
});
