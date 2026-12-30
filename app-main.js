'use strict';
// App de escritorio "Control Remoto iPhone": ventana mínima para encender/apagar, ver el enlace y el QR.
// Cerrar la ventana NO apaga el control: la app sigue en la barra de menú (Mac) o la bandeja (Windows).
// En Mac, ⌘Q y "Salir" del Dock también solo esconden: se cierra del todo únicamente desde el ícono de la barra de menú.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, powerMonitor, systemPreferences, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
// Copia actualizada: vive fuera de la app, pero usa las dependencias que quedaron adentro. Va antes de pedirlas.
// Está acá (y no solo en main.js) porque las apps ya instaladas tienen un main.js que no lo resuelve.
if (global.__CR && global.__CR.root !== global.__CR.base) {
  const Module = require('module');
  const deps = path.join(global.__CR.base, 'node_modules');
  const lookup = Module._nodeModulePaths;
  Module._nodeModulePaths = (from) => { const l = lookup.call(Module, from); return l.includes(deps) ? l : l.concat(deps); };
  if (!module.paths.includes(deps)) module.paths.push(deps); // este archivo ya tenía su lista armada
}
const QRCode = require('qrcode');
const { Remote } = require('./src/core');
const { Updater, markBootOk } = require('./src/updater');
const login = require('./src/login');

const isMac = process.platform === 'darwin';
const startHidden = process.argv.includes('--hidden'); // la abrió el sistema al iniciar sesión
if (isMac && startHidden) app.dock.hide();
const asarFix = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);

// ---- Un solo ejemplar ----
if (!app.requestSingleInstanceLock()) { app.exit(0); } // exit y no quit: en Mac, quit solo esconde

// ---- Guardado de ajustes ----
let storeData = {};
let storeFile = '';
const store = {
  get: (k, d) => (k in storeData ? storeData[k] : d),
  set: (k, v) => {
    storeData[k] = v;
    try { fs.writeFileSync(storeFile, JSON.stringify(storeData, null, 2)); } catch { /* sin guardar */ }
  },
};

let win = null;
let tray = null;
let remote = null;
let updater = null;
const CR = global.__CR || { root: __dirname, base: __dirname, shell: 1 };
const updatesDir = () => path.join(app.getPath('userData'), 'updates');
function currentVersion() {
  if (CR.root !== CR.base) {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8')).version; } catch { /* usa la incluida */ }
  }
  return app.getVersion();
}
// Versión que se bajó pero no pudo arrancar (la anota main.js): no se vuelve a ofrecer, para no quedar en bucle.
function failedUpdate() {
  try { return JSON.parse(fs.readFileSync(path.join(updatesDir(), 'fallo.json'), 'utf8')).version; } catch { return ''; }
}
let quitting = false;
let qrFor = '';
let qrData = '';

function assetPath(name) { return path.join(__dirname, 'assets', name); }

async function buildState() {
  const s = remote.state();
  if (s.links.main && s.links.main !== qrFor) {
    qrFor = s.links.main;
    qrData = await QRCode.toDataURL(qrFor, { margin: 1, width: 360, color: { dark: '#0d1015', light: '#ffffff' } });
  }
  if (!s.links.main) { qrFor = ''; qrData = ''; }
  return {
    ...s,
    qr: qrData,
    needsAccess: isMac ? !systemPreferences.isTrustedAccessibilityClient(false) : false,
    login: login.get(),
    isMac,
    version: currentVersion(),
    update: updater ? updater.state() : { status: 'off' },
  };
}

let pushing = false;
async function pushState() {
  if (pushing) return;
  pushing = true;
  try {
    const s = await buildState();
    if (win && !win.isDestroyed()) win.webContents.send('state', s);
    updateTray(s);
  } finally { pushing = false; }
}

function trayImage() {
  const file = isMac ? 'trayTemplate.png' : 'tray.png';
  const img = nativeImage.createFromPath(assetPath(file));
  if (isMac) img.setTemplateImage(true);
  return img;
}

function updateTray(s) {
  if (!tray) return;
  const status = !s.on ? 'Apagado' : s.client.connected ? `${s.client.device} conectado` : 'Esperando al celular';
  tray.setToolTip(`Control Remoto iPhone — ${status}`);
  const menu = Menu.buildFromTemplate([
    { label: status, enabled: false },
    { type: 'separator' },
    { label: s.on ? 'Apagar control remoto' : 'Encender control remoto', click: () => toggle(!s.on) },
    { label: 'Mostrar ventana', click: showWindow },
    ...(s.update && s.update.status === 'available' ? [{ label: `Actualizar a ${s.update.latest}`, click: doUpdate }] : []),
    { type: 'separator' },
    { label: isMac ? 'Cerrar del todo' : 'Salir', click: quitForReal },
  ]);
  tray.setContextMenu(menu);
}

function quitForReal() { quitting = true; app.quit(); }

async function doUpdate() {
  if (!updater) return;
  if (await updater.install()) {
    await new Promise((r) => setTimeout(r, 600));
    quitting = true;
    // Vuelve como estaba: con la ventana a la vista o solo en la barra.
    const visible = !!win && !win.isDestroyed() && win.isVisible();
    const args = process.argv.slice(1).filter((a) => a !== '--hidden');
    app.relaunch({ args: visible ? args : [...args, '--hidden'] });
    app.exit(0);
  }
}

async function toggle(on) {
  if (on) {
    if (isMac) systemPreferences.isTrustedAccessibilityClient(true); // pide el permiso la primera vez
    await remote.start();
  } else {
    await remote.stop();
  }
  pushState();
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (isMac) app.dock.show();
  pushState(); // el enlace puede haber cambiado (p. ej. el WiFi conectó después de iniciar)
}

function hideWindow() {
  if (win && !win.isDestroyed()) win.hide();
  if (isMac) app.dock.hide();
}

// Menú de la app en Mac: ⌘Q dice lo que hace (esconder), y Edición conserva copiar/pegar.
function setupMacMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { label: 'Ocultar en la barra de menú', accelerator: 'Cmd+Q', click: hideWindow },
    ] },
    { label: 'Edición', submenu: [
      { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' },
      { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' },
    ] },
    { label: 'Ventana', submenu: [
      { role: 'minimize', label: 'Minimizar' }, { role: 'close', label: 'Cerrar ventana' },
    ] },
  ]));
}

function createWindow() {
  win = new BrowserWindow({
    width: 400,
    height: 740,
    minWidth: 360,
    minHeight: 460,
    title: 'Control Remoto iPhone',
    backgroundColor: '#0d1015',
    show: false,
    autoHideMenuBar: true,
    icon: assetPath('icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu?.();
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    // Cerrar la ventana la esconde; la app sigue en la barra de menú / bandeja y el control sigue funcionando.
    if (!quitting) { e.preventDefault(); hideWindow(); }
  });
  win.webContents.on('did-finish-load', () => { markBootOk(CR.root, CR.base); pushState(); });
}

function setupIpc() {
  ipcMain.handle('state', () => buildState());
  ipcMain.handle('toggle', async (_e, on) => { await toggle(!!on); return buildState(); });
  ipcMain.handle('copy', (_e, which) => {
    const s = remote.state();
    const text = which === 'alt' ? s.links.alt : s.links.main;
    if (text) clipboard.writeText(text);
    return !!text;
  });
  ipcMain.handle('regen', async () => { await remote.regenerateToken(); return buildState(); });
  ipcMain.handle('login', (_e, on) => {
    const error = login.set(!!on);
    return { on: login.get(), error };
  });
  ipcMain.handle('access', () => {
    if (isMac) {
      systemPreferences.isTrustedAccessibilityClient(true);
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }
  });
  ipcMain.handle('selftest', () => runSelfTest());
  ipcMain.handle('hide', hideWindow);
  ipcMain.handle('update-check', async () => { if (updater) await updater.check(); return buildState(); });
  ipcMain.handle('update-install', async () => { doUpdate(); return buildState(); });
}

// Prueba de funcionamiento: mueve el puntero un poquito y lo devuelve; y verifica que el teclado escriba en el campo de la ventana.
async function runSelfTest() {
  const out = [];
  if (!remote.isOn) return { ok: false, steps: ['Primero encendé el control remoto.'] };
  const b = remote.backend;
  if (!b || !b.ready) {
    await new Promise((r) => { const t = setTimeout(r, 4000); b?.once('ready', () => { clearTimeout(t); r(); }); });
  }
  if (!remote.backend?.ready) return { ok: false, steps: ['El motor de entrada no arrancó. Mirá el registro.'] };

  const parse = (l) => (l ? l.split(' ').slice(1).map(Number) : null);
  const p1 = parse(await b.request('pos', 'pos'));
  b.send('m 40 0');
  await new Promise((r) => setTimeout(r, 150));
  const p2 = parse(await b.request('pos', 'pos'));
  b.send('m -40 0');
  if (!p1 || !p2) out.push('✗ El motor no respondió.');
  else if (Math.abs(p2[0] - p1[0]) < 5) {
    out.push(isMac ? '✗ El mouse no se movió: falta el permiso de Accesibilidad.' : '✗ El mouse no se movió.');
    return { ok: false, steps: out, needsAccess: isMac };
  } else out.push('✓ El mouse se mueve.');

  // Teclado: escribe en el campo de pruebas de la ventana.
  if (!win || win.isDestroyed()) return { ok: true, steps: out };
  const sample = 'Hola áéñ ¿?';
  win.show();
  app.focus({ steal: true });
  win.focus();
  await new Promise((r) => setTimeout(r, 300));
  if (!win.isFocused()) {
    out.push('– Teclado sin probar: la ventana no quedó al frente. Hacé clic en la ventana y probá de nuevo.');
    return { ok: true, steps: out };
  }
  const tryMode = async (mode) => {
    if (isMac) b.send('textmode ' + mode);
    await win.webContents.executeJavaScript('window.__prepareTypeTest()');
    await new Promise((r) => setTimeout(r, 250));    b.send('t ' + Buffer.from(sample, 'utf8').toString('base64'));
    await new Promise((r) => setTimeout(r, 700));
    return win.webContents.executeJavaScript('window.__readTypeTest()');
  };
  // En Mac se prueban varios métodos de escritura y se recuerda el primero que funcione.
  const lab = !!process.env.CR_TEST_DIR; // en pruebas se prueban todos los métodos y se anota cada resultado
  const modes = isMac ? ['cg', 'smart', 'paste'] : ['default'];
  let got = '';
  let used = '';
  let first = null;
  const attempts = [];
  for (const mode of modes) {
    got = await tryMode(mode);
    attempts.push(`${mode}: “${got}”`);
    if (got === sample && !first) first = mode;
    if (got === sample && !lab) break;
    used = mode;
  }
  if (first) { used = first; got = sample; }
  if (isMac && got === sample) { b.send('textmode ' + used); store.set('textMode', used); }
  if (got === sample) out.push('✓ El teclado escribe (incluye tildes y ñ).');
  else out.push(`✗ El teclado no escribió bien (llegó: “${got}”).`);
  if (process.env.CR_TEST_DIR) out.push('· intentos → ' + attempts.join(' | '));  return { ok: got === sample, steps: out };
}

app.whenReady().then(async () => {
  storeFile = path.join(app.getPath('userData'), 'config.json');
  try { storeData = JSON.parse(fs.readFileSync(storeFile, 'utf8')); } catch { storeData = {}; }

  const base = path.join(__dirname);
  remote = new Remote({
    webDir: path.join(base, 'web'),
    backendDir: asarFix(path.join(base, 'backend')),
    store,
    version: currentVersion(),
    log: (l) => console.log(l),
  });
  remote.on('state', pushState);

  // Actualizaciones: solo en la app instalada (o en pruebas con CR_UPDATE_URL).
  if (app.isPackaged || process.env.CR_UPDATE_URL) {
    updater = new Updater({ current: currentVersion(), shell: CR.shell, dir: updatesDir(), failed: failedUpdate(), url: process.env.CR_UPDATE_URL, log: (l) => console.log(l) });
    updater.on('state', () => { pushState(); remote.pushUpdate(); });
    remote.updates = { state: () => updater.state(), check: () => updater.check(), install: doUpdate };
    setTimeout(() => updater.check(), 8000);
    setInterval(() => { if (updater.s.status !== 'downloading') updater.check(); }, 6 * 3600 * 1000);
  }

  login.refresh();
  if (isMac) setupMacMenu();
  setupIpc();
  createWindow();
  tray = new Tray(trayImage());
  tray.on('click', () => { if (!isMac) showWindow(); });
  tray.on('double-click', showWindow);

  if (store.get('enabled', true)) {
    if (isMac) systemPreferences.isTrustedAccessibilityClient(true);
    await remote.start();
  }
  pushState();

  // Gancho de pruebas (solo con CR_TEST_DIR): captura de la ventana + autoprueba, y sale.
  if (process.env.CR_TEST_DIR) {
    const dir = process.env.CR_TEST_DIR;
    setTimeout(async () => {
      try {
        const shot = async (name) => fs.writeFileSync(path.join(dir, name), (await win.webContents.capturePage()).toPNG());
        if (!remote.isOn) await toggle(true);
        await new Promise((r) => setTimeout(r, 500));
        await shot('ventana-1-encendida.png');
        if (process.env.CR_TEST_LOGIN) fs.writeFileSync(path.join(dir, 'inicio.json'), JSON.stringify({ error: login.set(true), on: login.get() }));
        const res = process.env.CR_TEST_SKIPTEST ? { ok: true, steps: ['omitida'] } : await runSelfTest();
        fs.writeFileSync(path.join(dir, 'autoprueba.json'), JSON.stringify(res, null, 2));
        await shot('ventana-2-autoprueba.png');
        await toggle(false);
        await new Promise((r) => setTimeout(r, 400));
        await shot('ventana-3-apagada.png');
        fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify(remote.state(), null, 2));
        fs.writeFileSync(path.join(dir, 'version.txt'), currentVersion() + ' root=' + (CR.root === CR.base ? 'incluida' : 'actualizada'));
        store.set('enabled', true); // no dejar la config de prueba apagada
      } catch (e) { fs.writeFileSync(path.join(dir, 'error.txt'), String(e.stack || e)); }
      quitting = true; app.quit();
    }, Number(process.env.CR_TEST_DELAY || 3500));
  }

  app.on('activate', showWindow); // clic en el Dock
});

app.on('second-instance', (_e, argv) => { if (!argv.includes('--hidden')) showWindow(); });
app.on('before-quit', (e) => {
  if (isMac && !quitting) { e.preventDefault(); hideWindow(); return; }
  quitting = true;
});
// Apagar, reiniciar o cerrar la sesión de la Mac sí la cierra (si no, frenaría el apagado).
app.whenReady().then(() => {
  process.on('SIGTERM', quitForReal); // acá y no antes: Electron instala el suyo al arrancar
  let undo = null;
  powerMonitor.on('shutdown', () => {
    quitting = true;
    clearTimeout(undo);
    undo = setTimeout(() => { quitting = false; }, 120000); // por si se cancela el apagado
  });
});
app.on('will-quit', () => { remote?.stop(true); });
// Aunque no queden ventanas, la app sigue viva (es el comportamiento buscado).
app.on('window-all-closed', () => {});
