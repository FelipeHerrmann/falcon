'use strict';
// Downloads: salvam na pasta escolhida (Downloads, se nenhuma), sem sobrescrever, e ficam numa lista
// guardada no disco, que a página de downloads mostra. Os que estão baixando têm progresso e velocidade.
const { app, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const RUNS = /\.(desktop|sh|run|appimage|deb|rpm|jar|py|pl|exe|msi|bat|cmd|com|js)$/i; // não abre direto: só mostra na pasta
const KEEP = 300;
const list = []; // o mais recente primeiro
let nextId = 1;
const active = () => list.filter((d) => d.state === 'progressing');
const file = () => path.join(app.getPath('userData'), 'downloads.json');
const folder = (dir) => dir || process.env.NAV_DOWNLOADS || app.getPath('downloads');

// Lista da última vez. Os que estavam baixando quando o Falcon fechou ficam como interrompidos.
function load() {
  try {
    for (const d of JSON.parse(fs.readFileSync(file(), 'utf8')).slice(0, KEEP)) {
      if (typeof d?.file !== 'string') continue;
      list.push({ id: nextId++, file: d.file, url: String(d.url || ''), total: +d.total || 0, received: +d.received || 0, at: +d.at || 0, state: d.state === 'progressing' ? 'interrupted' : String(d.state || 'completed') });
    }
  } catch { /* primeira vez */ }
}
let saveTimer = null;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(write, 800); }
// Saindo: grava já o que ainda esperava.
function flush() { if (saveTimer) write(); }
function write() {
  clearTimeout(saveTimer); saveTimer = null;
  const data = list.slice(0, KEEP).map(({ file: f, url, total, received, at, state }) => ({ file: f, url, total, received, at, state }));
  try { fs.writeFileSync(file() + '.tmp', JSON.stringify(data), { mode: 0o600 }); fs.renameSync(file() + '.tmp', file()); } catch { /* sem disco */ }
}

function freePath(dir, name) {
  const { name: base, ext } = path.parse(name.replace(/[/\\\0]/g, '_').replace(/^\.+/, '') || 'download');
  for (let i = 0; ; i++) {
    const f = path.join(dir, i ? `${base} (${i})${ext}` : base + ext);
    if (!fs.existsSync(f) && !list.some((d) => d.file === f && d.state === 'progressing')) return f;
  }
}
// opts.dir: pasta escolhida nas configurações; opts.ask: perguntar onde salvar cada arquivo.
function add(item, changed, opts = {}) {
  const dir = folder(opts.dir);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { opts = { ...opts, ask: true }; } // sem pasta: pergunta onde salvar
  const d = { id: nextId++, item, file: freePath(dir, item.getFilename()), url: item.getURL(), total: item.getTotalBytes(), received: 0, at: Date.now(), state: 'progressing', speed: 0 };
  if (opts.ask) item.setSaveDialogOptions({ defaultPath: d.file }); else item.setSavePath(d.file);
  list.unshift(d);
  list.splice(KEEP);
  let last = { t: Date.now(), bytes: 0 };
  item.on('updated', (_e, state) => {
    if (item.getSavePath()) d.file = item.getSavePath();
    d.stalled = state === 'interrupted';
    d.paused = item.isPaused();
    d.total = item.getTotalBytes(); d.received = item.getReceivedBytes();
    const now = Date.now();
    if (now - last.t >= 500) { d.speed = Math.max(0, ((d.received - last.bytes) * 1000) / (now - last.t)); last = { t: now, bytes: d.received }; }
    changed();
  });
  item.once('done', (_e, state) => {
    if (item.getSavePath()) d.file = item.getSavePath();
    // Na janela de "salvar como", cancelar antes de escolher: não fica nada na lista.
    if (state === 'cancelled' && !item.getSavePath()) list.splice(list.indexOf(d), 1);
    d.state = state; d.item = null; d.received = item.getReceivedBytes(); d.total = item.getTotalBytes() || d.received; d.speed = 0;
    save(); changed();
  });
  save(); changed();
}
// Resumo para a barra: o download mais recente.
function summary() {
  const d = active()[0] || list.find((x) => Date.now() - x.at < 6 * 3600000);
  if (!d) return null;
  const name = path.basename(d.file);
  if (d.state === 'completed') return { name, status: 'Baixado' };
  if (d.state !== 'progressing') return { name, status: d.state === 'cancelled' ? 'Cancelado' : 'Falhou' };
  const { total, received } = d;
  return { name, busy: true, status: d.paused ? 'Pausado' : d.stalled ? 'Parado' : total ? `${Math.floor((received / total) * 100)}%` : `${(received / 1e6).toFixed(1)} MB` };
}
// Para a página de downloads.
function all() {
  return list.map((d) => ({
    id: d.id, name: path.basename(d.file), dir: path.dirname(d.file), url: d.url, total: d.total, received: d.received, at: d.at,
    state: d.state === 'progressing' ? (d.paused ? 'paused' : d.stalled ? 'stalled' : 'progressing') : d.state,
    speed: d.speed || 0, exists: d.state === 'completed' ? fs.existsSync(d.file) : false, runs: RUNS.test(d.file),
  }));
}
// Ações da página. Devolve false se não deu.
function act(id, what, changed) {
  const d = list.find((x) => x.id === id);
  if (!d) return false;
  const run = {
    open: () => (d.state === 'completed' && !RUNS.test(d.file) && fs.existsSync(d.file) ? (shell.openPath(d.file), true) : false),
    show: () => (fs.existsSync(d.file) ? (shell.showItemInFolder(d.file), true) : (shell.openPath(path.dirname(d.file)), true)),
    pause: () => (d.item && !d.paused ? (d.item.pause(), d.paused = true, true) : false),
    resume: () => (d.item?.canResume() ? (d.item.resume(), d.paused = false, true) : false),
    cancel: () => (d.item ? (d.item.cancel(), true) : false),
    // Baixa de novo, do mesmo endereço (o arquivo novo ganha um nome livre).
    retry: () => { if (!/^https?:/.test(d.url)) return false; list.splice(list.indexOf(d), 1); session.fromPartition('persist:web').downloadURL(d.url); return true; },
    remove: () => { if (d.item) return false; list.splice(list.indexOf(d), 1); return true; },
  }[what];
  const ok = run ? run() : false;
  if (ok) { save(); changed(); }
  return ok;
}
function clear(changed) { const keep = active(); list.length = 0; list.push(...keep); save(); changed(); }
function openFolder(dir) { const f = folder(dir); fs.mkdirSync(f, { recursive: true }); shell.openPath(f); }

module.exports = { load, flush, add, active, summary, all, act, clear, openFolder, folder };
