'use strict';
// App de escritorio "Control Remoto iPhone": ventana mínima para encender/apagar, ver el enlace y el QR.
// Cerrar la ventana NO apaga el control: la app sigue abierta (Dock / barra de menú / bandeja).
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, systemPreferences, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { Remote } = require('./src/core');

const isMac = process.platform === 'darwin';
const asarFix = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);

// ---- Un solo ejemplar ----
if (!app.requestSingleInstanceLock()) { app.quit(); }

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
    login: app.getLoginItemSettings().openAtLogin,
    isMac,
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
    { type: 'separator' },
    { label: 'Salir', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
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
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    // Cerrar la ventana la esconde; la app sigue en el Dock / bandeja y el control sigue funcionando.
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  win.webContents.on('did-finish-load', pushState);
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
    app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle('access', () => {
    if (isMac) {
      systemPreferences.isTrustedAccessibilityClient(true);
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }
  });
  ipcMain.handle('selftest', () => runSelfTest());
  ipcMain.handle('hide', () => { win?.hide(); });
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
  const modes = isMac ? ['ns', 'smart', 'paste', 'se'].concat(lab ? ['cg'] : []) : ['default'];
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
    log: (l) => console.log(l),
  });
  remote.on('state', pushState);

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
        const res = await runSelfTest();
        fs.writeFileSync(path.join(dir, 'autoprueba.json'), JSON.stringify(res, null, 2));
        await shot('ventana-2-autoprueba.png');
        await toggle(false);
        await new Promise((r) => setTimeout(r, 400));
        await shot('ventana-3-apagada.png');
        fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify(remote.state(), null, 2));
        store.set('enabled', true); // no dejar la config de prueba apagada
      } catch (e) { fs.writeFileSync(path.join(dir, 'error.txt'), String(e.stack || e)); }
      quitting = true; app.quit();
    }, Number(process.env.CR_TEST_DELAY || 3500));
  }

  app.on('activate', showWindow); // clic en el Dock
});

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { remote?.stop(true); });
// Aunque no queden ventanas, la app sigue viva (es el comportamiento buscado).
app.on('window-all-closed', () => {});
