'use strict';
// "Abrir al iniciar": en Mac se usa un LaunchAgent propio, porque el ítem de inicio normal no permite pasar --hidden
// (se abriría la ventana en cada arranque). En Windows, el registro de inicio de Electron.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const isMac = process.platform === 'darwin';
const LABEL = 'com.valen.controlremotoiphone.inicio';
const WIN = { args: ['--hidden'] };
const plistPath = () => path.join(os.homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// AbandonProcessGroup: sin esto, al "Actualizar y reiniciar" launchd mataría también a la copia nueva.
function plist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(process.execPath)}</string><string>--hidden</string></array>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
</dict>
</plist>
`;
}

function get() {
  return isMac ? fs.existsSync(plistPath()) : app.getLoginItemSettings(WIN).openAtLogin;
}

/** Devuelve un mensaje de error, o '' si salió bien. No carga el agente ahora: rige desde el próximo inicio de sesión. */
function set(on) {
  if (!isMac) { app.setLoginItemSettings({ openAtLogin: on, ...WIN }); return ''; }
  try {
    if (!on) { fs.rmSync(plistPath(), { force: true }); return ''; }
    if (/^\/Volumes\/|\/AppTranslocation\//.test(process.execPath)) return 'Primero arrastrá la app a Aplicaciones y abrila desde ahí.';
    fs.mkdirSync(path.dirname(plistPath()), { recursive: true });
    fs.writeFileSync(plistPath(), plist());
    return '';
  } catch (e) { return 'No se pudo guardar: ' + (e.message || e); }
}

/** Al arrancar: pasa el ítem de inicio de versiones anteriores al nuevo, y corrige la ruta si la app se movió. */
function refresh() {
  if (!isMac || !app.isPackaged) return;
  try {
    const old = app.getLoginItemSettings().openAtLogin;
    if (!old && !get()) return;
    if (get() && fs.readFileSync(plistPath(), 'utf8') === plist() && !old) return;
    if (!set(true) && old) app.setLoginItemSettings({ openAtLogin: false });
  } catch { /* queda como estaba */ }
}

module.exports = { get, set, refresh };
