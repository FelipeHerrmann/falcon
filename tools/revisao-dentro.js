// Carregado dentro do Falcon só pelo tools/revisao.mjs: responde aos diálogos e deixa o teste olhar o processo principal.
const { dialog, shell, Menu } = require('electron');
const T = (globalThis.T = { dialogs: [], answer: 1, opened: [], menu: null, filters: process.env.SEM_FILTROS ? 'fora' : 'ok' });
dialog.showMessageBox = async (...a) => { T.dialogs.push(a.at(-1)); return { response: T.answer }; };
dialog.showMessageBoxSync = (...a) => { T.dialogs.push(a.at(-1)); return T.answer; };
shell.openExternal = async (u) => { T.opened.push(u); };
Menu.prototype.popup = function () { T.menu = this; };
const real = globalThis.fetch;
globalThis.fetch = (...a) => (T.filters === 'fora' ? Promise.reject(new Error('sem rede')) : real(...a));
require('node:http').createServer((q, r) => {
  let b = ''; q.on('data', (d) => { b += d; }); q.on('end', async () => {
    try { r.end(JSON.stringify({ v: await (0, eval)(b) ?? null })); } catch (e) { r.end(JSON.stringify({ e: e.message })); }
  });
}).listen(Number(process.env.REVISAO), '127.0.0.1');
globalThis.E = require('electron');
