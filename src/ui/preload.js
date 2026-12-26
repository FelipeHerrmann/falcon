'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nav', {
  cmd: (name, arg) => ipcRenderer.send('cmd', name, arg),
  ask: (name, arg) => ipcRenderer.invoke('query', name, arg),
  on: (name, fn) => {
    if (['state', 'focus-address', 'open-find', 'found', 'login'].includes(name)) ipcRenderer.on(name, (_e, data) => fn(data));
  },
});
// Primeiro desenho da barra: o main.js espera por ele para começar o trabalho pesado.
new PerformanceObserver((_l, o) => { o.disconnect(); ipcRenderer.send('pintou'); }).observe({ type: 'paint', buffered: true });
