'use strict';
// Downloads: salva direto na pasta Downloads, sem sobrescrever, e guarda os da sessão para o menu.
const { app, Menu, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const RUNS = /\.(desktop|sh|run|appimage|deb|rpm|jar|py|pl|exe|msi|bat|cmd|com|js)$/i; // não abre direto: só mostra na pasta
const list = [];
const active = () => list.filter((d) => d.state === 'progressing');

function freePath(dir, name) {
  const { name: base, ext } = path.parse(name.replace(/[/\\\0]/g, '_').replace(/^\.+/, '') || 'download');
  for (let i = 0; ; i++) {
    const file = path.join(dir, i ? `${base} (${i})${ext}` : base + ext);
    if (!fs.existsSync(file) && !list.some((d) => d.file === file && d.state === 'progressing')) return file;
  }
}
function add(item, changed) {
  const dir = process.env.NAV_DOWNLOADS || app.getPath('downloads');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { return; } // sem pasta: o Electron pergunta onde salvar
  const d = { item, file: freePath(dir, item.getFilename()), state: 'progressing' };
  item.setSavePath(d.file);
  list.unshift(d);
  list.splice(20);
  item.on('updated', (_e, state) => { d.stalled = state === 'interrupted'; changed(); });
  item.once('done', (_e, state) => { d.state = state; d.item = null; changed(); });
  changed();
}
// Resumo para a barra: o download mais recente.
function summary() {
  const d = active()[0] || list[0];
  if (!d) return null;
  const name = path.basename(d.file);
  if (d.state === 'completed') return { name, status: 'Baixado' };
  if (d.state !== 'progressing') return { name, status: d.state === 'cancelled' ? 'Cancelado' : 'Falhou' };
  const total = d.item.getTotalBytes(), got = d.item.getReceivedBytes();
  return { name, busy: true, status: d.stalled ? 'Parado' : total ? `${Math.floor((got / total) * 100)}%` : `${(got / 1e6).toFixed(1)} MB` };
}
function menu(win, changed) {
  Menu.buildFromTemplate([
    ...list.slice(0, 8).map((d) => ({ label: path.basename(d.file).slice(0, 60), submenu: d.state === 'progressing' ? [
      { label: 'Cancelar', click: () => d.item?.cancel() },
      ...(d.stalled ? [{ label: 'Continuar', click: () => d.item?.resume() }] : []),
    ] : [
      { label: 'Abrir', visible: !RUNS.test(d.file), enabled: d.state === 'completed' && fs.existsSync(d.file), click: () => shell.openPath(d.file) },
      { label: 'Mostrar na pasta', enabled: fs.existsSync(d.file), click: () => shell.showItemInFolder(d.file) },
    ] })),
    { type: 'separator' },
    { label: 'Abrir a pasta Downloads', click: () => shell.openPath(process.env.NAV_DOWNLOADS || app.getPath('downloads')) },
    { label: 'Limpar esta lista', enabled: list.some((d) => d.state !== 'progressing'), click: () => { const keep = active(); list.length = 0; list.push(...keep); changed(); } },
  ]).popup({ window: win });
}
module.exports = { add, active, summary, menu };
