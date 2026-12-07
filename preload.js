'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  toggle: (on) => ipcRenderer.invoke('toggle', on),
  copy: (which) => ipcRenderer.invoke('copy', which),
  regen: () => ipcRenderer.invoke('regen'),
  login: (on) => ipcRenderer.invoke('login', on),
  access: () => ipcRenderer.invoke('access'),
  selftest: () => ipcRenderer.invoke('selftest'),
  hide: () => ipcRenderer.invoke('hide'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateInstall: () => ipcRenderer.invoke('update-install'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
});
