'use strict';
require('node:module').enableCompileCache?.();
// Aberto por um terminal que depois fechou, um simples aviso no console viraria uma janela de erro.
for (const out of [process.stdout, process.stderr]) out.on('error', () => {});
const { app, BaseWindow, WebContentsView, Menu, clipboard, dialog, ipcMain, nativeImage, nativeTheme, screen, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
// O bloqueador (o maior módulo) só é carregado depois que a janela e a barra já estão subindo.
const { toUrl, isWebUrl, SEARCH } = require('./url');
const os = require('node:os');
const turbo = require('./turbo');
const hw = require('./hardware');
const { popular, popularOrigin, isGoto, isSafeLink, isLiveApp, named, siteLabel, STARTERS, guesses, isSafeVisit, isLikely } = require('./sites');
const { openHistory } = require('./history');
const downloads = require('./downloads');
const hits = require('./acertos');
const installer = require('./instalar');
const updater = require('./atualizar');
const { openFavorites } = require('./favorites');
const { OPTIONS, BAR, accepts, cleanTheme, prefs, loadPrefs, setPref } = require('./prefs');

let favs = null;
const FAV_BAR = 30; // mesmo valor no ui.css
const showsFavs = () => prefs.favBar && !!favs?.all().length;
const barHeight = () => prefs.barSize + (showsFavs() ? FAV_BAR : 0); // abas + barra + favoritos
const SUSPEND_AFTER = Number(process.env.NAV_SUSPEND_MS) || 10 * 60 * 1000;
// Com RAM sobrando, abas paradas ficam congeladas na memória (voltam na hora) em vez de recarregar.
// Quanto cada recurso pode gastar depende do computador (hardware.js) e da memória livre agora.
const freeMem = () => hw.free();
const tier = () => hw.load().tier;
const roomy = () => freeMem() > (tier() === 'forte' ? 4e9 : 3e9);
const tight = () => freeMem() < (tier() === 'modesto' ? 1.2e9 : 1.5e9); // memória curta: descarrega cedo e não prepara nada
const suspendAfter = () => {
  if (tight()) return Math.min(60000, SUSPEND_AFTER);
  if (process.env.NAV_SUSPEND_MS) return SUSPEND_AFTER;
  // Modesto: 5 minutos, para sobrar RAM. Nos outros, só quando falta RAM (relieve): parada há 1 minuto já pode sair.
  return tier() === 'modesto' ? hw.plan().suspendX * SUSPEND_AFTER : 60000;
};
// Falta RAM? Começa abaixo de um limite e só para bem acima dele, para não ficar oscilando.
let short = false;
function lowMemory() {
  const low = Math.min(3e9, Math.max(1.2e9, hw.load().ram * 0.15)), free = freeMem();
  short = free < (short ? low * 1.4 : low);
  return short;
}
// Tira da memória uma aba por vez: a parada há mais tempo primeiro, conversas e e-mail por último.
function relieve() {
  if (!lowMemory() && tier() !== 'modesto') return;
  const [tab] = allTabs().filter(canSuspend).sort((a, b) => isLiveApp(a.url) - isLiveApp(b.url) || a.lastActive - b.lastActive);
  if (tab) suspend(tab);
}

if (process.env.NAV_USER_DATA) app.setPath('userData', process.env.NAV_USER_DATA);
Menu.setApplicationMenu(null);
// O AppImage altera o ambiente para si mesmo; programas abertos daqui (pasta, PDF) precisam do original.
if (process.env.APPDIR) {
  for (const name of ['PATH', 'XDG_DATA_DIRS', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) {
    const rest = (process.env[name] || '').split(':').filter((d) => d && !d.startsWith(process.env.APPDIR)).join(':');
    if (rest) process.env[name] = rest; else delete process.env[name];
  }
}
const single = app.requestSingleInstanceLock({ version: app.getVersion(), image: process.env.APPIMAGE || '' });
if (!single) app.exit(0);
loadPrefs();
if (single) turbo.ramCache(); // só quem abriu primeiro pode mexer no cache
turbo.gpu(prefs.gpu);

const WEB_PREFS = { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:web',
  focusOnNavigation: false, additionalArguments: [`--nav-off=${process.env.NAV_OFF || ''}`, '--nav-video=h264'] };
// YouTube: H.264 por padrão, que quase toda placa acelera, mas vai só até 1080p. Em telas maiores,
// libera VP9 e AV1 se a placa deste computador decodificar em 4K.
function setVideo(codec) { WEB_PREFS.additionalArguments[1] = `--nav-video=${process.env.NAV_VIDEO || codec}`; }
async function chooseVideo() {
  const big = screen.getAllDisplays().some((d) => Math.min(d.size.width, d.size.height) * d.scaleFactor > 1200);
  if (!big) return setPref('videoCodec', 'h264');
  const ask = (type) => `navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType: '${type}', width: 3840, height: 2160, bitrate: 2e7, framerate: 60 } }).then((r) => r.supported && r.powerEfficient, () => false)`;
  const [av1, vp9] = await windows[0].ui.webContents.executeJavaScript(`Promise.all([${ask('video/mp4; codecs="av01.0.13M.08"')}, ${ask('video/webm; codecs="vp09.00.51.08"')}])`);
  setPref('videoCodec', av1 ? 'av1' : vp9 ? 'vp9' : 'h264');
  setVideo(prefs.videoCodec);
}

const FREEZE_AFTER = Number(process.env.NAV_FREEZE_MS) || hw.plan().freezeMs; // modesto congela antes, para sobrar processador
const uploads = new WeakMap(); // última vez que a página enviou um arquivo
const uploading = (wc) => Date.now() - (uploads.get(wc) || 0) < 5 * 60 * 1000;

let blocker, hist;
// Ícone do Falcon na barra de tarefas, no Alt+Tab e nos popups (sem ele, o Linux mostra o do Electron).
let logo;
const falconIcon = () => (logo ??= nativeImage.createFromPath(path.join(__dirname, 'icon.png')));
// Cada janela tem a sua barra (ui), as suas abas e a aba ativa. A primeira é a principal.
// 'here' é a janela em que a pessoa está mexendo: comandos, atalhos e pré-abertura valem para ela.
const windows = [];
let here = null;
const cur = () => here || windows[0];
let nextId = 1;
let quitting = false;
let closingAll = false;
const closedTabs = [];
const sessionFile = () => path.join(app.getPath('userData'), 'abas.json');

const allTabs = () => windows.flatMap((w) => w.tabs);
const findTab = (id) => allTabs().find((t) => t.id === id);
const active = (w = cur()) => w?.tabs.find((t) => t.id === w.activeId);
const shown = (tab) => !!tab && tab.w.activeId === tab.id; // a aba à vista na janela dela
const live = (tab) => tab?.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
const tabOf = (wc) => (wc ? allTabs().find((t) => live(t) === wc) : undefined); // sem página (download pedido pelo Falcon): nenhuma aba
const uiOf = (wc) => windows.find((w) => w.ui.webContents === wc);
// A janela de uma página ou de uma barra (para atalhos e botões do mouse).
const windowOf = (wc) => uiOf(wc) || tabOf(wc)?.w;
const use = (wc) => { const w = windowOf(wc); if (w) here = w; return w; };
// Uma página só pertence a uma janela por vez: tira de onde estiver antes de pôr em outra.
function unparent(view) { for (const w of windows) if (!w.win.isDestroyed()) w.win.contentView.removeChildView(view); }

// ---------- estado enviado para a interface ----------
// Sem janela indicada, avisa todas: são poucas, e cada uma só recebe o que é dela.
function push(only) {
  for (const w of only?.ui ? [only] : windows) pushTo(w); // algo que não é janela (um evento) vale como todas
}
function pushTo(w) {
  if (w.pushTimer) return;
  // O primeiro aviso sai na hora; só rajadas (carregando páginas) são agrupadas.
  w.pushTimer = setTimeout(() => {
    w.pushTimer = null;
    w.lastPush = Date.now();
    const { win, ui, tabs, activeId } = w;
    if (win.isDestroyed() || ui.webContents.isDestroyed()) return;
    const cur = active(w);
    ui.webContents.send('state', {
      activeId, sites: `${prefs.showSites} ${prefs.hiddenSites.length}`, many: windows.length > 1,
      tabs: tabs.map((t) => ({
        id: t.id, title: t.title, icon: t.icon, loading: t.loading, audible: !!live(t)?.isCurrentlyAudible(),
        suspended: !t.view && !!t.url,
      })),
      url: cur?.url || '',
      error: cur?.error || null,
      loading: !!cur?.loading,
      canBack: canBack(cur),
      canForward: canForward(cur),
      blocked: cur?.blocked || 0,
      blocking: !!blocker,
      ready: !!blocker, download: downloads.summary(),
      page: cur?.page || '', theme: prefs.theme, color: prefs.color, font: prefs.font, clock: prefs.clock, barSize: prefs.barSize, large: win.isMaximized() || win.isFullScreen(), update: { ...updater.state },
      accent: prefs.accent, custom: prefs.themes.find((t) => t.id === prefs.color) || null, showShield: prefs.showShield,
      starred: !!cur?.url && favs.has(cur.url), favs: showsFavs() ? favs.all().slice(0, 60) : null,
    });
  }, Math.max(0, 30 - (Date.now() - w.lastPush)));
}

let saveTimer = null;
function saveSession() {
  if (resting) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSession, 1000);
}
function writeSession() {
  clearTimeout(saveTimer);
  // A principal fica em 'tabs' e 'active', como antes; as outras janelas vão em 'more'.
  const one = (w) => { const list = w.tabs.filter((t) => isWebUrl(t.url)); return { tabs: list.map((t) => ({ url: t.url, title: t.title, icon: t.icon, ...(startsHome(t) && { home: true }) })), active: list.indexOf(active(w)) }; };
  const [main, ...rest] = windows.map((w, i) => (i ? { ...one(w), bounds: w.win.getNormalBounds() } : one(w)));
  if (!main) return;
  const data = { ...main, more: rest.filter((w) => w.tabs.length) };
  try {
    fs.writeFileSync(sessionFile() + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(sessionFile() + '.tmp', sessionFile());
  } catch (e) { console.error('Falha ao salvar abas:', e.message); }
}

// ---------- layout ----------
// w.overlay: altura das sugestões ou do pedido de senha, por cima da página
function placeUi(w = cur()) {
  const tab = active(w);
  const extra = w.overlay && tab?.url && !tab.error && !w.pageFullscreen ? Math.min(400, w.overlay) : 0;
  const { width, height } = w.win.getContentBounds();
  w.ui.setBounds({ x: 0, y: 0, width, height: extra ? barHeight() + extra : height });
}
// O Chromium não desenha páginas totalmente cobertas. A pré-aberta fica com 1 pixel no canto
// da janela em uso, no tamanho real, para já estar desenhada quando for usada.
function placePre() {
  const w = cur();
  if (!w || w.win.isDestroyed()) return;
  const { width, height } = w.win.getContentBounds();
  const list = [...pool.values()].filter((p) => !p.parked);
  // Cada uma fica com um pixel próprio; a última da lista entra primeiro, por baixo.
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].w !== w) { unparent(list[i].view); list[i].w = w; }
    w.win.contentView.addChildView(list[i].view);
    list[i].view.setBounds({ x: width - 1, y: height - 1 - i, width, height: Math.max(0, height - barHeight()) });
  }
}
// Sem janela indicada, arruma todas.
function layout(only) {
  for (const w of only?.ui ? [only] : windows) if (!w.win.isDestroyed()) layoutOf(w);
}
function layoutOf(w) {
  const { width, height } = w.win.getContentBounds();
  placeUi(w);
  const top = w.pageFullscreen ? 0 : barHeight();
  const tab = active(w);
  for (const t of w.tabs) {
    if (!t.view) continue;
    // Sem página (ou com erro), a interface por baixo fica visível.
    const show = t === tab && !t.error && !!t.url;
    t.view.setVisible(show);
    if (show) t.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }
}

// ---------- abas ----------
function createTab({ url = '', title = '', icon = '', background = false, load = true, after = null, page = '', restored = false, history = null, home = false, back = home === true ? [homeEntry()] : [], fwd = [], index = -1, w = after?.w || cur() } = {}) {
  const { tabs } = w;
  const tab = {
    w, id: nextId++, url, title: title || url || (PAGES[page] || 'Nova aba'), icon, view: null, history,
    loading: false, error: null, blocked: 0, lastActive: Date.now(),
    likely: 0, scrolled: 0, back, fwd, page, recorded: restored ? url : '', typed: false,
  };
  // Nova aba: deixa conectados o buscador e os sites mais visitados, que costumam ser o próximo passo.
  if (!url && !page) { preconnect(SEARCH); for (const it of topSites().slice(0, 4)) preconnect(it.url); }
  const at = index >= 0 ? Math.min(index, tabs.length) : after && tabs.includes(after) ? tabs.indexOf(after) + 1 : tabs.length;
  tabs.splice(at, 0, tab);
  if (!background) activate(tab.id);
  else if (url && load) wake(tab);
  layout(w); push(w); saveSession();
  return tab;
}

function activate(id) {
  const tab = findTab(id);
  if (!tab) return;
  const w = tab.w;
  const prev = active(w);
  if (prev !== tab) dropKind('pagina');
  if (prev) prev.lastActive = Date.now();
  if (prev !== tab) live(prev)?.stopFindInPage('clearSelection');
  w.activeId = id;
  tab.lastActive = Date.now();
  live(tab)?.setAudioMuted(false);
  if (tab.url && !tab.view) wake(tab);
  setFrozen(live(tab), false);
  layout(w);
  if (tab.url && !tab.error) live(tab)?.focus();
  else { w.ui.webContents.focus(); if (!tab.page) w.ui.webContents.send('focus-address'); }
  push(w); saveSession();
}

// Tira a aba da janela dela sem fechar a página (para fechar de vez ou levar a outra janela).
function takeOut(tab) {
  const w = tab.w, i = w.tabs.indexOf(tab);
  if (i < 0) return;
  w.tabs.splice(i, 1);
  if (w.activeId === tab.id) w.activeId = null;
  if (!w.tabs.length) { if (windows.length > 1 && !quitting) w.win.close(); return; }
  if (w.activeId === null) activate(w.tabs[Math.min(i, w.tabs.length - 1)].id);
}

// Guarda a aba que vai fechar, com o histórico dela e o lugar na faixa, para poder reabrir.
function remember(tab) {
  if (!isWebUrl(tab.url)) return;
  const wc = live(tab);
  [...tab.back, ...tab.fwd].forEach(unload);
  closedTabs.push({ url: tab.url, title: tab.title, icon: tab.icon, history: wc ? historyOf(wc) : tab.history, back: tab.back, fwd: tab.fwd, index: tab.w.tabs.indexOf(tab) });
  if (closedTabs.length > 25) closedTabs.shift();
}
function reopenTab() { const t = closedTabs.pop(); if (t) createTab({ ...t, restored: true }); }

function closeTab(id) {
  const tab = findTab(id);
  if (!tab) return;
  const w = tab.w;
  remember(tab);
  // A última aba da última janela: fica uma nova guia no lugar.
  if (w.tabs.length === 1 && windows.length === 1) createTab({ w });
  takeOut(tab);
  destroyView(tab);
  [...tab.back, ...tab.fwd].forEach(unload);
  layout(w);
  push(); saveSession();
}

function destroyView(tab) {
  const view = tab.view;
  if (!view) return;
  tab.view = null;
  tab.loading = false;
  unparent(view);
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

// ---------- páginas guardadas para Voltar e Avançar ----------
// A pré-aberta entra no lugar da atual; a atual fica guardada, viva, para voltar na hora.
// Páginas vivas para o Voltar e o Avançar.
const keepAlive = () => (tight() || (tier() !== 'modesto' && freeMem() < 2e9) ? 0 : roomy() ? hw.plan().keep : Math.min(2, hw.plan().keep));
const historyOf = (wc) => ({ entries: wc.navigationHistory.getAllEntries(), index: wc.navigationHistory.getActiveIndex() });
function shelve(tab) {
  const wc = live(tab);
  const { view, url, title, icon, blocked, history, recorded } = tab;
  if (wc) {
    view.setVisible(false);
    wc.setAudioMuted(true);
    wc.executeJavaScript('document.querySelectorAll("video,audio").forEach((m) => m.pause())').catch(() => {})
      .then(() => { if (!tabOf(wc) && !uploading(wc)) setFrozen(wc, true); });
  }
  tab.view = null;
  const entry = { view: wc ? view : null, history, url, title, icon, blocked, recorded, at: Date.now() };
  if (isLiveApp(url)) unload(entry); // guardada, ela impediria de abrir o aplicativo de novo
  return entry;
}
// Fecha a página guardada, mas mantém o histórico dela.
// A nova aba, como primeira página do Voltar.
const homeEntry = () => ({ view: null, history: null, url: '', title: 'Nova aba', icon: '', blocked: 0, recorded: '', at: Date.now() });
const startsHome = (tab) => !!tab.back.length && !tab.back[0].url;
function unload(entry) {
  if (!entry.view) return;
  const wc = entry.view.webContents;
  if (!wc.isDestroyed()) entry.history = historyOf(wc);
  unparent(entry.view);
  if (!wc.isDestroyed()) wc.close();
  entry.view = null;
}
function trim(tab) {
  const all = [...tab.back, ...tab.fwd].filter((e) => e.view).sort((a, b) => b.at - a.at);
  all.slice(keepAlive()).forEach(unload);
}
function dropForward(tab) { tab.fwd.forEach(unload); tab.fwd = []; }
function unshelve(tab, entry) {
  if (entry.view && (entry.view.webContents.isDestroyed() || entry.view.webContents.isCrashed())) unload(entry);
  const { view, history, url, title, icon, blocked, recorded } = entry;
  Object.assign(tab, { view, history, url, title, icon, blocked, recorded, error: null, loading: false });
  if (view) { setFrozen(view.webContents, false); view.webContents.setAudioMuted(false); } else if (url) wake(tab); // sem endereço: é a nova aba
  trim(tab);
}
const canBack = (tab) => !!live(tab)?.navigationHistory.canGoBack() || !!tab?.back.length;
const canForward = (tab) => !!live(tab)?.navigationHistory.canGoForward() || !!tab?.fwd.length;

// Descarrega a página da memória e guarda o histórico para voltar depois.
function suspend(tab) {
  const wc = live(tab);
  if (!wc) return;
  tab.history = historyOf(wc);
  destroyView(tab);
  [...tab.back, ...tab.fwd].forEach(unload);
  push();
}

// Congela a página escondida: para scripts e temporizadores, mas ela continua na memória e volta na hora.
const frozen = new WeakSet();
function setFrozen(wc, on) {
  if (!wc || wc.isDestroyed() || frozen.has(wc) === on || !turbo.on('congelar')) return;
  try {
    if (on) { if (wc.debugger.isAttached() || wc.isDevToolsOpened()) return; wc.debugger.attach('1.3'); frozen.add(wc); }
    else frozen.delete(wc);
    wc.debugger.sendCommand('Page.setWebLifecycleState', { state: on ? 'frozen' : 'active' })
      .catch(() => {}).finally(() => { if (!wc.isDestroyed() && !frozen.has(wc) && wc.debugger.isAttached()) wc.debugger.detach(); });
  } catch { frozen.delete(wc); }
}
function canFreeze(tab) {
  const wc = live(tab);
  if (!wc || shown(tab) || tab.loading || tab.usesDevices || wc.isCurrentlyAudible() || uploading(wc)) return false;
  let u; try { u = new URL(tab.url); } catch { return false; }
  return !isLiveApp(tab.url) && decisions.get(`${u.origin} notifications`) !== true && Date.now() - tab.lastActive > FREEZE_AFTER;
}

function canSuspend(tab) {
  const wc = live(tab);
  return wc && !shown(tab) && !tab.loading && !tab.usesDevices &&
    !uploading(wc) && !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() && Date.now() - tab.lastActive > suspendAfter();
}

// Mantém uma aba vazia já aberta na RAM, pronta para a próxima navegação.
let spare = null;
let spareTimer = null;
function warmSpare() {
  if (!turbo.on('aquecer')) return;
  clearTimeout(spareTimer);
  spareTimer = setTimeout(() => {
    if (spare || quitting || tight()) return;
    const view = new WebContentsView({ webPreferences: WEB_PREFS });
    view.webContents.loadURL('about:blank').then(() => { spare = view; }, () => view.webContents.close());
  }, 1500);
}
function takeSpare() {
  const view = spare;
  spare = null;
  warmSpare();
  if (!view || view.webContents.isDestroyed() || view.webContents.isCrashed()) return null;
  // Tira a página vazia do histórico, senão o botão Voltar levaria a ela.
  view.webContents.once('did-navigate', () => { view.webContents.navigationHistory.clear(); push(); });
  return view;
}

// Abre a conexão antes do clique ou do Enter.
const warmed = new Map(); // a conexão ociosa cai em cerca de 30 s
function preconnect(url) {
  const origin = isWebUrl(url) ? originOf(url) : '';
  if (!origin || prefs.speed === 'desligado' || Date.now() - (warmed.get(origin) || 0) < 20000 || !turbo.on('preconexao')) return;
  if (warmed.size > 200) warmed.clear();
  warmed.set(origin, Date.now());
  session.fromPartition('persist:web').preconnect({ url: origin, numSockets: 1 });
}

function ensureView(tab) {
  if (tab.view) return tab.view.webContents;
  const view = (!tab.history && takeSpare()) || new WebContentsView({ webPreferences: WEB_PREFS });
  tab.view = view;
  tab.w.win.contentView.addChildView(view);
  view.setVisible(false);
  wire(tab, view.webContents);
  return view.webContents;
}

// A janela abre na hora; só a primeira página espera o bloqueador ficar pronto.
// Abre um endereço; erros chegam por did-fail-load. Os filtros não precisam estar prontos: blocker.js segura o conteúdo.
function open(wc, load) { if (!wc.isDestroyed()) Promise.resolve(load()).catch(() => {}); }

function wake(tab) {
  if (!tab.view && !tab.history && adopt(tab, tab.url)) return;
  const wc = ensureView(tab);
  const h = tab.history;
  tab.history = null;
  const url = tab.url;
  open(wc, () => (h?.entries.length ? wc.navigationHistory.restore(h) : wc.loadURL(url)));
}

function navigate(input) {
  let url = named(input)?.url || toUrl(input);
  if (url) url = readySearch(url);
  const tab = active();
  if (!url || !tab) return;
  // Vai direto ao endereço certo do site (com ou sem www) e evita um redirecionamento.
  const u = new URL(url);
  if (u.pathname === '/' && !u.search && !/^https?:/i.test(input.trim())) url = (hist.originOf(u.host) || popularOrigin(u.host) || u.origin) + '/';
  if (!tab.url && !tab.page) tab.back.push(homeEntry());
  if (tab.page) Object.assign(tab, { page: '', url: '' });
  dropForward(tab);
  tab.typed = true;
  // Sem 'https://' escrito, o endereço seguro é um palpite: se o site só tiver http, abre por ele.
  tab.guess = url.startsWith('https:') && !named(input) && !/^[a-z][a-z\d+.-]*:\/\//i.test(input.trim()) && !hist.originOf(u.host)?.startsWith('https:') && !popularOrigin(u.host) ? originOf(url) : '';
  dropOthers(url);
  if (!adopt(tab, url)) {
    Object.assign(tab, { error: null, url, history: null });
    const wc = ensureView(tab);
    open(wc, () => wc.loadURL(url));
  }
  layout(); live(tab)?.focus(); push();
}

// Coloca a página pré-aberta na aba. Devolve false se não houver uma pronta para este endereço.
function adopt(tab, url) {
  const p = takePre(url);
  if (!p) return false;
  if (tab.view) {
    if (tab.error) destroyView(tab); else tab.back.push(shelve(tab));
    dropForward(tab);
  }
  const wc = p.view.webContents;
  Object.assign(tab, { view: p.view, url, history: null, error: null, blocked: p.blocked, icon: p.icon, title: wc.getTitle() || url, loading: wc.isLoading() });
  p.view.setVisible(false);
  if (p.w !== tab.w) { unparent(p.view); tab.w.win.contentView.addChildView(p.view); }
  wire(tab, wc);
  wc.setAudioMuted(false);
  if (p.landed) landed(tab, p.landed, 200);
  dropKind('pagina'); dropKind('digitar'); dropKind('pesquisa');
  if (!wc.isLoading()) wc.send('olhar');
  trim(tab);
  return true;
}

// Páginas prontas, fora da vista: as que você provavelmente vai abrir. Quantas cabem depende da RAM livre.
const pool = new Map(); // endereço → página
const waiting = new Map(); // endereço → agendada, esperando o atraso
const PRIORITY = { pagina: 0, digitar: 1, pesquisa: 1, mouse: 2 };
const spaSites = new Set(['https://www.youtube.com', 'https://m.youtube.com', 'https://music.youtube.com']);
const preOf = (wc) => { for (const p of pool.values()) if (p.view.webContents === wc) return p; return null; };
// Quantas páginas prontas cabem. Forte usa a sobra sem dó; modesto fica com uma, a do próximo clique.
function poolLimit() {
  const free = freeMem(), t = tier();
  if (!turbo.on('preabrir') || prefs.speed === 'desligado' || tight()) return 0;
  if (t === 'modesto') return 1;
  if (free >= 2e9 && onBattery()) return prefs.speed === 'maximo' ? 4 : 1;
  if (free < 2e9) return 0;
  if (prefs.speed !== 'maximo' || free < 3e9) return t === 'forte' ? 2 : 1;
  if (t === 'medio') return free > 5e9 ? 4 : 2;
  return free > 10e9 ? 12 : free > 6e9 ? 10 : free > 4e9 ? 6 : 3;
}
function drop(p) {
  if (!p.counted) { p.counted = true; hits.page(p.why, p.failed ? 'falhas' : 'sobras'); }
  clearTimeout(p.timer); clearTimeout(p.parkTimer);
  if (pool.get(p.url) === p) pool.delete(p.url);
  unparent(p.view);
  if (!p.view.webContents.isDestroyed()) p.view.webContents.close();
}
function dropKind(kind, keep = new Set()) {
  for (const [url, w] of waiting) if (w.kind === kind && !keep.has(url)) { clearTimeout(w.timer); waiting.delete(url); }
  for (const p of [...pool.values()]) if (p.kind === kind && !keep.has(p.url)) drop(p);
}
// Vai abrir esta página: só ela continua pronta. (Num clique, este aviso chega antes de a página pronta ser usada.)
function dropOthers(url) { likelyRun++; for (const kind in PRIORITY) dropKind(kind, new Set([url])); }
function dropPre() { for (const kind in PRIORITY) dropKind(kind); }
// Já carregada: congela para não gastar processador enquanto espera.
function park(p) {
  if (pool.get(p.url) !== p || p.parked || p.view.webContents.isDestroyed()) return;
  p.parked = true;
  p.view.setVisible(false);
  setFrozen(p.view.webContents, true);
}
const inPage = (wc, code) => wc.executeJavaScriptInIsolatedWorld(999, [{ code }]);
const readStore = (wc) => inPage(wc, 'JSON.stringify(Object.entries(sessionStorage))').catch(() => null);
// Leva à página pré-aberta o que mudou no sessionStorage da aba depois da cópia.
async function syncStore(from, p) {
  if (!p || p.snapshot === null || p.store !== null) return;
  const now = await Promise.race([readStore(from), new Promise((r) => setTimeout(r, 150, null))]);
  if (!now || now === p.snapshot || p.view.webContents.isDestroyed()) return;
  const old = new Map(JSON.parse(p.snapshot)), cur = new Map(JSON.parse(now));
  const set = [...cur].filter(([k, v]) => old.get(k) !== v), del = [...old.keys()].filter((k) => !cur.has(k));
  await Promise.race([inPage(p.view.webContents, `for(const [k,v] of ${JSON.stringify(set)})sessionStorage.setItem(k,v);for(const k of ${JSON.stringify(del)})sessionStorage.removeItem(k)`).catch(() => {}), new Promise((r) => setTimeout(r, 150))]);
}
// Avisos do site (alert, confirm) não podem aparecer enquanto a página está escondida: ela é descartada, e no clique abre normal.
// O Electron não tem opção para isso; '-run-dialog' é o evento interno dele. Se mudar, os avisos voltam a aparecer (npm run revisao acusa).
function quiet(wc, hidden, giveUp) {
  const shows = wc.listeners('-run-dialog');
  if (!shows.length) return;
  wc.removeAllListeners('-run-dialog');
  wc.on('-run-dialog', (info, reply) => { if (hidden()) { reply(false, ''); giveUp(); } else for (const show of shows) show.call(wc, info, reply); });
}
function prerender(url, { delay = 60, referrer = '', from = null, kind = 'mouse' } = {}) {
  if (!url || !url.startsWith('https:') || isLiveApp(url) || url === active()?.url || !poolLimit()) return;
  const have = pool.get(url) || waiting.get(url);
  if (have && PRIORITY[have.kind] >= PRIORITY[kind]) { have.at = Date.now(); return; }
  if (pool.has(url)) { have.kind = kind; have.at = Date.now(); return; }
  if (have) clearTimeout(have.timer);
  if (kind === 'mouse') {
    // O alvo mudou: o que ainda carregava para o alvo anterior para já; das prontas, ficam as mais recentes.
    const old = [...pool.values()].filter((p) => p.kind === 'mouse').sort((a, b) => b.at - a.at);
    const keep = tier() === 'forte' && prefs.speed === 'maximo' ? 3 : 1;
    old.forEach((p, i) => { if (!p.done || i >= keep) drop(p); });
    // Rolando, os links passam embaixo do mouse parado: espera a página parar.
    if (from && Date.now() - (active()?.scrolled || 0) < 500) delay = Math.max(delay, 450);
  }
  if (kind === 'mouse') for (const [u, w] of waiting) if (w.kind === 'mouse') { clearTimeout(w.timer); waiting.delete(u); }
  const turn = { kind, at: Date.now() };
  waiting.set(url, turn);
  turn.timer = setTimeout(async () => {
    // Mesmo site: a página nova precisa da mesma sessão da aba (sessionStorage), como num clique normal.
    let store = null;
    // O link do Google só redireciona para outro site, que não usa a sessão da busca.
    if (from && !isGoto(url) && originOf(from.getURL()) === originOf(url)) {
      store = await readStore(from);
      if (waiting.get(url) !== turn) return;
      if (quitting || from.isDestroyed() || store === null) { waiting.delete(url); return; }
    }
    waiting.delete(url);
    // Sem vaga: sai a menos importante e mais antiga; nunca uma mais importante que esta.
    while (pool.size >= poolLimit()) {
      const [worst] = [...pool.values()].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.at - b.at);
      if (!worst || PRIORITY[worst.kind] > PRIORITY[kind]) return;
      drop(worst);
    }
    const view = takeSpare() || new WebContentsView({ webPreferences: WEB_PREFS });
    const p = { w: cur(), url, view, kind, why: kind, at: Date.now(), store, snapshot: store, landed: '', icon: '', blocked: 0, failed: false, parked: false };
    pool.set(url, p);
    const wc = view.webContents;
    placePre();
    view.setVisible(true);
    wc.setAudioMuted(true);
    const giveUp = () => { p.failed = true; setImmediate(() => { if (pool.get(url) === p) drop(p); }); };
    // O Google esconde o destino: se era um desses aplicativos, desiste antes de ele abrir.
    wc.on('did-redirect-navigation', (d) => { if (d.isMainFrame && isLiveApp(d.url)) giveUp(); });
    wc.on('will-navigate', (e) => { if (pool.get(url) === p && e.isMainFrame && isLiveApp(e.url)) { e.preventDefault(); giveUp(); } });
    quiet(wc, () => pool.get(url) === p, giveUp);
    wc.on('did-navigate', (_e, to, code) => {
      // O Google desconfiou da quantidade de pesquisas: para de adiantar por um tempo, antes que ele peça captcha.
      if (kind === 'pesquisa' && (code === 429 || /\/sorry\//.test(to))) { searchPause = Date.now() + 15 * 60000; giveUp(); }
      p.landed = to; if (code >= 400) p.failed = true; });
    wc.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) p.failed = true; });
    wc.on('page-favicon-updated', (_e, icons) => { p.icon = goodIcon(icons); });
    wc.once('did-stop-loading', () => { p.done = true; p.parkTimer = setTimeout(park, 1500, p); });
    p.parkTimer = setTimeout(park, 12000, p);
    open(wc, () => wc.loadURL(url, referrer ? { httpReferrer: referrer } : {}));
    p.timer = setTimeout(() => { if (pool.get(url) === p) drop(p); }, kind === 'pagina' ? 180000 : 60000);
  }, delay);
}
// O powerMonitor do Electron não percebeu a bateria neste Linux; o sistema informa direto.
let power = { at: 0, battery: false };
function onBattery() {
  if (Date.now() - power.at > 10000) power = { at: Date.now(), battery: readBattery() };
  return power.battery;
}
function readBattery() {
  const dir = '/sys/class/power_supply';
  const read = (n, f) => { try { return fs.readFileSync(`${dir}/${n}/${f}`, 'utf8').trim(); } catch { return ''; } };
  try { const mains = fs.readdirSync(dir).filter((n) => read(n, 'type') === 'Mains'); return mains.length > 0 && mains.every((n) => read(n, 'online') === '0'); } catch { return false; }
}
// Links mais prováveis da página aberta (os maiores na tela): abre um de cada vez, depois que ela terminou.
let likelyRun = 0;
async function openLikely(tab, wc, urls) {
  const run = ++likelyRun;
  const still = () => run === likelyRun && shown(tab) && live(tab) === wc && !quitting;
  // Links prováveis da página: forte até 8, médio 3, modesto 1 (na bateria, até 2; modesto, nenhum). Sempre sobra vaga para o mouse.
  const slots = onBattery() ? (tier() === 'modesto' ? 0 : Math.min(poolLimit() - 1, 2)) : Math.min(poolLimit() - (tier() === 'modesto' ? 0 : 2), hw.plan().likely);
  if (prefs.speed !== 'maximo' || slots < 1 || !turbo.on('pagina') || spaSites.has(originOf(tab.url)) || wc.isCurrentlyAudible()) return;
  const want = urls.filter((u) => isWebUrl(u) && isLikely(tab.url, u) && u !== tab.url).slice(0, slots);
  dropKind('pagina', new Set(want));
  for (const url of want) {
    if (!still() || (!pool.has(url) && tab.likely >= hw.plan().likelyCap)) return; // teto por página, para quem rola muito
    if (pool.has(url)) continue;
    while (still() && Date.now() - tab.scrolled < 500) await new Promise((r) => setTimeout(r, 200)); // rolagem primeiro
    if (!still()) return;
    tab.likely++;
    prerender(url, { delay: 0, referrer: originOf(tab.url) + '/', from: wc, kind: 'pagina' });
    for (let i = 0; i < 30 && still() && (waiting.has(url) || (pool.has(url) && !pool.get(url).done)); i++) await new Promise((r) => setTimeout(r, 200));
  }
}
// Começou a digitar um endereço: vai sair desta página. O que ainda carregava dela para, e a rede fica livre para o próximo site.
function quitLikely() {
  likelyRun++;
  dropKind('pagina', new Set([...pool.values()].filter((p) => p.done).map((p) => p.url)));
}
ipcMain.on('rolando', (e) => { const tab = tabOf(e.sender); if (shown(tab)) tab.scrolled = Date.now(); });
ipcMain.on('provaveis', (e, urls) => {
  const tab = tabOf(e.sender);
  if (!shown(tab)) return;
  here = tab.w;
  if (Array.isArray(urls) && tab && !tab.loading && live(tab) === e.sender && e.senderFrame === e.sender.mainFrame) openLikely(tab, e.sender, urls.slice(0, 12).map(String));
});
function linkAhead(tab, wc, url, delay) {
  if (!shown(tab)) return;
  here = tab.w;
  preconnect(url);
  if (!spaSites.has(originOf(tab.url)) && isSafeLink(tab.url, url)) prerender(url, { delay, referrer: originOf(tab.url) + '/', from: wc });
}
// O mouse está indo para este link.
ipcMain.on('mira', (e, url) => {
  const tab = tabOf(e.sender);
  if (typeof url === 'string' && isWebUrl(url) && live(tab) === e.sender && e.senderFrame === e.sender.mainFrame) linkAhead(tab, e.sender, url, 20);
});
function takePre(url) {
  const w = waiting.get(url);
  if (w) { clearTimeout(w.timer); waiting.delete(url); }
  const p = pool.get(url);
  if (!p) return null;
  // store ainda aqui = a página não recebeu a sessão da aba; melhor carregar do jeito normal.
  if (p.failed || p.store || p.view.webContents.isDestroyed()) { p.failed = true; drop(p); return null; }
  clearTimeout(p.timer); clearTimeout(p.parkTimer);
  pool.delete(url);
  p.counted = true; hits.page(p.why, p.done ? 'prontas' : 'carregando');
  setFrozen(p.view.webContents, false);
  return p;
}
// Os mais visitados mudam devagar: a consulta (que percorre o histórico inteiro) vale por um minuto.
let topCache = null;
function topSites() {
  if (!hist) return [];
  if (!topCache || Date.now() - topCache.at > 60000) topCache = { at: Date.now(), list: hist.top() };
  return topCache.list;
}
const goodIcon = (icons) => icons.find((u) => /^(https:|data:image\/)/.test(u) && u.length < 20000) || '';

function landed(tab, url, code) {
  const wc = live(tab);
  Object.assign(tab, { url, title: wc.getTitle() || url });
  if (isWebUrl(url) && !isGoto(url) && url !== tab.recorded && !(code >= 400)) {
    if (prefs.keep !== 'nunca') { hist.visit(url, tab.typed); topCache = null; }
    if (wc.getTitle()) hist.title(url, wc.getTitle());
    if (tab.icon) hist.icon(url, tab.icon);
  }
  tab.recorded = url;
  tab.typed = false;
  push(); saveSession();
}

// O da rede é o mais rápido nos sites do dia a dia: o roteador já tem a resposta. No modo automático,
// o Chromium volta ao DNS da rede se o servidor escolhido falhar.
const DNS = {
  rede: ['Da sua rede (mais rápido nos sites que você já usa)', ''],
  google: ['Google', 'https://dns.google/dns-query'], cloudflare: ['Cloudflare', 'https://cloudflare-dns.com/dns-query'],
  quad9: ['Quad9', 'https://dns.quad9.net/dns-query'],
};
function applyDns() {
  const server = (DNS[prefs.dns] || DNS.rede)[1];
  app.configureHostResolver({ enableBuiltInResolver: true, enableAdditionalDnsQueryTypes: true, secureDnsMode: server ? 'automatic' : 'off', ...(server && { secureDnsServers: [server] }) });
}

// Um DNS que perde consultas deixa a página parada por uns 5 segundos, e parece que o navegador é lento.
// Com 3 travadas em 30 minutos, oferece a troca, uma vez só. Nada muda sem a pessoa aceitar.
const DNS_SLOW = Number(process.env.NAV_DNS_LENTO) || 2500; // a variável é só para testes
let stalls = [];
ipcMain.on('dns', async (e, ms) => {
  if (!Number.isFinite(ms) || ms < DNS_SLOW || !tabOf(e.sender) || e.senderFrame !== e.sender.mainFrame || prefs.dns !== 'rede' || prefs.dnsAvisado) return;
  stalls = [...stalls.filter((t) => Date.now() - t < 30 * 60000), Date.now()];
  if (stalls.length < 3) return;
  stalls = [];
  setPref('dnsAvisado', true);
  const { response } = await dialog.showMessageBox(cur().win, { type: 'question', message: 'O DNS da sua rede está travando', detail: 'Ele é quem descobre o endereço de cada site, e algumas páginas ficaram paradas esperando a resposta.\n\nCom o Cloudflare, isso costuma parar. Em troca, ele passa a receber os nomes dos sites que você abre. Dá para mudar depois em Menu > DNS.', buttons: ['Deixar como está', 'Usar o Cloudflare'], defaultId: 1, cancelId: 0 });
  if (response === 1) { prefs.dnsEscolhido = true; setPref('dns', 'cloudflare'); applyDns(); push(); }
});

function makeDefault() {
  require('node:child_process').execFile('xdg-settings', ['set', 'default-web-browser', 'navegador-leve.desktop'], (err) => {
    dialog.showMessageBox(cur().win, err
      ? { type: 'error', message: 'Não foi possível trocar o navegador padrão', detail: 'Instale o navegador pelo menu do sistema e tente de novo.' }
      : { type: 'info', message: 'Falcon agora é o navegador padrão', detail: 'Links de outros programas vão abrir aqui.' });
  });
}

const PAGES = { history: 'Histórico', settings: 'Configurações', favorites: 'Favoritos', downloads: 'Downloads' };
function openPage(page) {
  const open = cur().tabs.find((t) => t.page === page);
  if (open) activate(open.id); else createTab({ page });
}
const openHistoryPage = () => openPage('history');

function reload(hard) {
  const tab = active();
  const wc = live(tab);
  if (!wc) return;
  if (tab.error) return navigate(tab.url);
  hard ? wc.reloadIgnoringCache() : wc.reload();
}

function go(delta) {
  const tab = active();
  const h = live(tab)?.navigationHistory;
  if (!tab) return;
  // A próxima página ainda não chegou: Voltar só cancela, e a que está na tela continua.
  if (delta < 0 && tab.loading && !tab.error && h?.length()) {
    const here = h.getEntryAtIndex(h.getActiveIndex())?.url;
    if (isWebUrl(here || '') && here !== tab.url) {
      live(tab).stop();
      Object.assign(tab, { url: here, title: live(tab).getTitle() || here, loading: false, recorded: here });
      layout(); push(); saveSession();
      return;
    }
  }
  tab.error = null;
  const from = delta < 0 ? tab.back : tab.fwd;
  const to = delta < 0 ? tab.fwd : tab.back;
  // Avançar para uma página guardada só vale do ponto em que ela foi aberta.
  const inside = delta < 0 ? h?.canGoBack() : h?.canGoForward() && !(from.length && h.getActiveIndex() === from.at(-1).fromIndex);
  if (inside) { if (delta < 0) h.goBack(); else h.goForward(); }
  else if (from.length) {
    const entry = from.pop();
    const old = shelve(tab);
    unshelve(tab, entry);
    old.fromIndex = live(tab)?.navigationHistory.getActiveIndex();
    to.push(old);
    trim(tab);
    if (tab.url) live(tab)?.focus();
    else { tab.w.ui.webContents.focus(); tab.w.ui.webContents.send('focus-address'); }
    saveSession();
  }
  layout(); push();
}
// Dois dedos de lado no touchpad (gestos.js). Com 0, só pergunta o que dá para fazer.
ipcMain.handle('gesto', (e, step) => {
  const w = uiOf(e.sender) || tabOf(e.sender)?.w, tab = w && active(w);
  if (!prefs.gestures || !tab || e.senderFrame !== e.sender.mainFrame || (e.sender !== w.ui.webContents && live(tab) !== e.sender)) return null;
  const can = { back: canBack(tab), forward: canForward(tab) };
  if (step !== -1 && step !== 1) return can;
  if (!(step < 0 ? can.back : can.forward)) return null;
  here = w;
  go(step);
  // Os dedos ainda estão andando: o que apareceu espera eles pararem.
  for (const wc of [live(tab), w.ui.webContents]) if (wc && wc !== e.sender) wc.send('gesto-espera');
  return can;
});

// Conexão fechada, recusada, sem TLS, sem resposta ou vazia. Certificado inválido não entra: aí o aviso tem de aparecer.
const NO_HTTPS = new Set([-100, -101, -102, -107, -118, -324]);
function wire(tab, wc) {
  const mine = () => tab.view?.webContents === wc;
  wc.on('did-start-loading', () => { if (mine()) { tab.loading = true; push(); } });
  wc.on('did-stop-loading', () => { if (mine()) { tab.loading = false; push(); } });
  wc.on('did-navigate', (_e, url, code) => {
    if (!mine()) return;
    Object.assign(tab, { error: null, blocked: 0, icon: '', guess: '', usesDevices: false });
    tab.likely = 0;
    if (isWebUrl(url) && url !== tab.recorded) hits.normal(); // recarregar e restaurar não contam
    if (shown(tab)) { dropKind('pagina'); dropKind('digitar'); dropKind('pesquisa'); }
    landed(tab, url, code);
    if (shown(tab)) layout(tab.w);
  });
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (!main || !mine()) return;
    // O site troca de página sozinho, sem carregar outra: pré-abrir ali seria desperdício.
    if (pool.has(url)) { spaSites.add(originOf(url)); dropPre(); }
    landed(tab, url);
  });
  wc.on('page-title-updated', (_e, title) => { if (mine()) { tab.title = title; if (isWebUrl(tab.url)) hist.title(tab.url, title); push(); saveSession(); } });
  wc.on('page-favicon-updated', (_e, icons) => {
    if (mine()) { tab.icon = goodIcon(icons); if (tab.icon && isWebUrl(tab.url)) hist.icon(tab.url, tab.icon); push(); }
  });
  wc.on('audio-state-changed', () => push(tab.w));
  wc.on('update-target-url', (_e, url) => { if (mine()) linkAhead(tab, wc, url, 80); });
  // Clique num link já pré-aberto: troca de página em vez de carregar de novo.
  wc.on('will-navigate', (e) => {
    if (!e.isMainFrame) return;
    // Página guardada para o Voltar não navega sozinha: abriria uma segunda cópia do site, escondida.
    if (!mine()) return e.preventDefault();
    const p = pool.get(e.url);
    if (p && !p.failed && !p.store) {
      setFrozen(p.view.webContents, false);
      e.preventDefault();
      setImmediate(async () => {
        await syncStore(wc, p);
        if (!mine() || wc.isDestroyed()) return;
        if (!adopt(tab, e.url)) wc.loadURL(e.url).catch(() => {});
        layout(tab.w); if (shown(tab)) live(tab)?.focus(); push(tab.w);
      });
    }
    dropForward(tab);
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || !mine()) return; // -3 = navegação cancelada
    const guessed = tab.guess && tab.guess === originOf(url);
    tab.guess = '';
    if (guessed && NO_HTTPS.has(code)) return void wc.loadURL(url.replace(/^https:/, 'http:')).catch(() => {});
    Object.assign(tab, { error: { code, desc }, url: url || tab.url, title: 'Erro ao abrir', loading: false });
    if (shown(tab)) layout(tab.w);
    push(tab.w);
  });
  wc.on('render-process-gone', (_e, d) => {
    if (!mine() || d.reason === 'clean-exit') return;
    tab.error = { code: d.reason, desc: 'A página parou de funcionar' };
    layout(); push();
  });
  wc.on('enter-html-full-screen', () => { const w = tab.w; if (shown(tab)) { w.pageFullscreen = true; w.wasFullscreen = w.win.isFullScreen(); w.win.setFullScreen(true); layout(w); } });
  wc.on('leave-html-full-screen', () => { const w = tab.w; if (w.pageFullscreen) { w.pageFullscreen = false; if (!w.wasFullscreen) w.win.setFullScreen(false); layout(w); } });
  wc.on('found-in-page', (_e, r) => tab.w.ui.webContents.send('found', { current: r.activeMatchOrdinal, total: r.matches }));
  wc.on('context-menu', (_e, p) => { here = tab.w; contextMenu(tab, wc, p); });
  wc.on('before-input-event', (e, input) => { use(wc); shortcut(e, input, tab.url); });
  wc.on('zoom-changed', (_e, way) => { if (shown(tab)) { here = tab.w; zoom(way === 'in' ? 0.5 : -0.5); } });
  wc.on('before-mouse-event', (e, mouse) => { use(wc); sideButtons(e, mouse); });
  wc.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(tab.w.win, {
      type: 'question', message: 'Sair desta página?', detail: 'As alterações podem não ter sido salvas.',
      buttons: ['Ficar', 'Sair'], defaultId: 0, cancelId: 0,
    });
    if (r === 1) e.preventDefault();
  });
}

const editItems = (wc, p) => [
  { label: 'Recortar', enabled: p.editFlags.canCut, click: () => wc.cut() }, { label: 'Copiar', enabled: p.editFlags.canCopy, click: () => wc.copy() },
  { label: 'Colar', enabled: p.editFlags.canPaste, click: () => wc.paste() }, { label: 'Selecionar tudo', click: () => wc.selectAll() }];
function contextMenu(tab, wc, p) {
  const items = [], line = { type: 'separator' };
  const text = p.selectionText.trim();
  if (p.isEditable && p.misspelledWord) items.push(
    ...p.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => wc.replaceMisspelling(word) })),
    { label: 'Adicionar ao dicionário', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, line);
  if (isWebUrl(p.linkURL)) items.push(
    { label: 'Abrir link em nova aba', click: () => createTab({ url: p.linkURL, background: true, after: tab }) },
    { label: 'Salvar link', click: () => wc.downloadURL(p.linkURL) },
    { label: 'Copiar endereço do link', click: () => clipboard.writeText(p.linkURL) }, line);
  if (p.mediaType === 'image' && p.srcURL) items.push(
    ...(isWebUrl(p.srcURL) ? [{ label: 'Abrir imagem em nova aba', click: () => createTab({ url: p.srcURL, background: true, after: tab }) }] : []),
    { label: 'Salvar imagem', click: () => wc.downloadURL(p.srcURL) },
    { label: 'Copiar imagem', click: () => wc.copyImageAt(p.x, p.y) }, line);
  if (p.isEditable) items.push(...editItems(wc, p));
  else if (text) items.push({ label: 'Copiar', click: () => wc.copy() });
  // '&' marcaria uma tecla de atalho no menu; dobrado, aparece como é.
  if (text) items.push({ label: `Pesquisar “${(text.length > 30 ? text.slice(0, 30) + '…' : text).replace(/\s+/g, ' ').replace(/&/g, '&&')}” no Google`, click: () => createTab({ url: SEARCH + encodeURIComponent(text.slice(0, 1000)), after: tab }) });
  if (!items.length) items.push(
    { label: 'Voltar', enabled: canBack(tab), click: () => go(-1) },
    { label: 'Avançar', enabled: canForward(tab), click: () => go(1) },
    { label: 'Recarregar', click: () => reload() },
    { label: 'Imprimir…', click: () => wc.print() });
  if (items.at(-1) !== line) items.push(line);
  items.push({ label: 'Inspecionar', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(items).popup({ window: tab.w.win });
}

// ---------- atalhos ----------
function cycle(step) {
  const { tabs } = cur(), i = tabs.indexOf(active());
  activate(tabs[(i + step + tabs.length) % tabs.length].id);
}
function zoom(step) {
  const wc = live(active());
  if (wc) wc.setZoomLevel(step === 0 ? 0 : Math.max(-5, Math.min(5, wc.getZoomLevel() + step)));
}
function toUi(channel, data, w = cur()) { w.ui.webContents.focus(); w.ui.webContents.send(channel, data); }

// Editores que têm atalhos próprios para estas teclas: lá, quem responde é a página.
const OWN_KEYS = /(^|\.)(docs\.google\.com|officeapps\.live\.com|office\.com|figma\.com|vscode\.dev|github\.dev)$/;
const YIELDS = new Set(['C+f', 'C+p', 'C+h', 'C+j', 'C+d', 'C+,', 'CS+o', 'CS+b', 'CS+delete']);
function shortcut(event, input, url = '') {
  if (input.type !== 'keyDown') return;
  const k = input.key.toLowerCase();
  const mod = `${input.control ? 'C' : ''}${input.shift ? 'S' : ''}${input.alt ? 'A' : ''}`;
  const map = {
    'C+t': () => createTab(), 'C+w': () => closeTab(cur().activeId),
    'CS+t': () => reopenTab(), 'C+n': () => newWindow(), 'C+p': () => live(active())?.print(),
    'C+h': () => openHistoryPage(), 'C+j': () => openPage('downloads'), 'C+,': () => openPage('settings'), 'C+d': () => commands.star(), 'CS+o': () => openPage('favorites'), 'CS+b': () => commands.setting({ name: 'favBar', value: !prefs.favBar }), 'CS+delete': () => clearHistoryDialog(),
    'C+l': () => toUi('focus-address'), 'C+f': () => toUi('open-find'),
    'C+r': () => reload(), '+f5': () => reload(), 'CS+r': () => reload(true), 'C+f5': () => reload(true),
    'C+tab': () => cycle(1), 'CS+tab': () => cycle(-1), 'C+pagedown': () => cycle(1), 'C+pageup': () => cycle(-1),
    'A+arrowleft': () => go(-1), 'A+arrowright': () => go(1),
    'C+=': () => zoom(0.5), 'C++': () => zoom(0.5), 'CS++': () => zoom(0.5), 'C+-': () => zoom(-0.5), 'C+0': () => zoom(0),
    '+f11': () => toggleFull(),
    '+f12': () => live(active())?.toggleDevTools(),
  };
  let run = map[`${mod}+${k}`];
  if (!run && mod === 'C' && /^[1-9]$/.test(k)) { const { tabs } = cur(); run = () => activate((k === '9' ? tabs.at(-1) : tabs[k - 1])?.id); }
  if (run && url && YIELDS.has(`${mod}+${k}`) && OWN_KEYS.test(URL.parse(url)?.hostname || '')) return;
  if (run) { event.preventDefault(); run(); }
}

// Botões laterais do mouse: voltam e avançam ao apertar, na página, nos quadros dela e na barra.
function sideButtons(event, mouse) {
  if ((mouse.button !== 'back' && mouse.button !== 'forward') || !/^mouse(Down|Up)$/.test(mouse.type)) return;
  event.preventDefault();
  const step = mouse.button === 'back' ? -1 : 1;
  if (mouse.type === 'mouseDown' && (step < 0 ? canBack : canForward)(active())) go(step);
}

// ---------- comandos vindos da interface ----------
// Tema próprio (ou Void): os sites acompanham o claro ou escuro do fundo.
function matchMode() {
  const own = prefs.themes.find((t) => t.id === prefs.color);
  if (!own) return;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(own.bg.slice(i, i + 2), 16));
  setPref('theme', 0.299 * r + 0.587 * g + 0.114 * b < 128 ? 'dark' : 'light');
}
function toggleMaximize() {
  const { win } = cur();
  if (win.isFullScreen()) win.setFullScreen(false); else if (win.isMaximized()) win.unmaximize(); else win.maximize();
}
function toggleFull() { const { win } = cur(); win.setFullScreen(!win.isFullScreen()); }
const commands = {
  ready: () => push(),
  navigate: (text) => navigate(String(text)),
  openHistory: () => openHistoryPage(),
  search: (text) => navigate(SEARCH + encodeURIComponent(String(text))),
  hideSite: (url) => { if (isWebUrl(url)) { setPref('hiddenSites', [...new Set([...prefs.hiddenSites, url])]); push(); } },
  minimize: () => cur().win.minimize(),
  maximize: () => toggleMaximize(),
  moveTab: ({ id, target } = {}) => {
    const { tabs } = cur(), from = tabs.findIndex((t) => t.id === id), to = tabs.findIndex((t) => t.id === target);
    if (from < 0 || to < 0 || from === to) return;
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    push(); saveSession();
  },
  openUrl: (url) => { if (isWebUrl(url)) navigate(url); },
  // Mouse em cima de uma aba suspensa: recarrega antes do clique, sem som.
  wakeTab: (id) => {
    const tab = findTab(id);
    if (!tab || tab.view || !tab.url || tab.page || tab.error || shown(tab) || tight() || (tier() !== 'modesto' && freeMem() < 2e9)) return;
    tab.lastActive = Date.now();
    wake(tab);
    live(tab)?.setAudioMuted(true);
    push();
  },
  // Mouse parado num atalho ou numa sugestão.
  hintSearch: (text) => { const t = String(text).slice(0, 200); if (t && prefs.suggestions && canAsk(t)) searchAhead(t, 60); },
  hint: (url) => { if (isWebUrl(url) && isSafeVisit(url)) prerender(url); },
  removeHistory: (urls) => { for (const url of [urls].flat().slice(0, 1000)) hist.remove(String(url)); topCache = null; },
  setting: ({ name, value } = {}) => {
    if (name === 'dns' && Object.hasOwn(DNS, value)) { prefs.dnsEscolhido = true; setPref('dns', value); applyDns(); }
    else if (accepts(name, value)) setPref(name, value);
    else return;
    if (name === 'speed') dropPre();
    if (name === 'gpu' || name === 'forceDark') needsRestart = true;
    if (name === 'gpu') turbo.forgetCrash();
    if (name === 'color' && value === 'void') setPref('theme', 'dark');
    if (name === 'color') matchMode();
    if (name === 'barSize' || name === 'favBar') layout();
    push();
  },
  update: () => {
    if (updater.state.status === 'pronta') { updater.setRestart(true); closeAll(); } else updater.download();
  },
  releasePage: () => createTab({ url: 'https://github.com/FelipeHerrmann/falcon/releases/latest' }),
  settingsPage: () => openPage('settings'),
  saveTheme: (t) => {
    const theme = cleanTheme(t);
    if (!theme) return;
    const others = prefs.themes.filter((x) => x.id !== theme.id);
    if (others.length >= 40) return;
    setPref('themes', [...others, theme]); setPref('color', theme.id); matchMode(); push();
  },
  star: () => {
    const tab = active();
    if (!isWebUrl(tab?.url)) return;
    if (favs.has(tab.url)) favs.remove(tab.url); else favs.add(tab);
    layout(); push();
  },
  removeFavorite: (url) => { favs.remove(String(url)); layout(); push(); },
  moveFavorite: ({ url, target } = {}) => { favs.move(url, target); push(); },
  openTab: (url) => { if (isWebUrl(url)) createTab({ url, background: true, after: active() }); },
  favoriteMenu: (url) => {
    if (!favs.has(url)) return;
    Menu.buildFromTemplate([
      { label: 'Abrir em nova aba', click: () => createTab({ url, after: active() }) },
      { label: 'Editar favoritos', click: () => openPage('favorites') },
      { type: 'separator' },
      { label: 'Remover dos favoritos', click: () => commands.removeFavorite(url) },
      { label: 'Esconder esta barra', click: () => commands.setting({ name: 'favBar', value: false }) },
    ]).popup({ window: cur().win });
  },
  restoreSites: () => { setPref('hiddenSites', []); push(); },
  // Enquanto as sugestões estão abertas, a interface fica por cima da página.
  overlay: (open) => {
    const w = cur();
    w.overlay = Math.max(0, Number(open) || 0);
    if (w.overlay) w.win.contentView.addChildView(w.ui); else w.win.contentView.addChildView(w.ui, 0);
    placeUi();
    placePre();
  },
  menu: () => { const { win } = cur(); Menu.buildFromTemplate([
    { label: 'Nova aba', accelerator: 'Ctrl+T', click: () => createTab() },
    { label: 'Nova janela', accelerator: 'Ctrl+N', click: () => newWindow() },
    { label: 'Reabrir aba fechada', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => reopenTab() },
    { label: 'Reabrir abas da última vez', visible: lastTabs.length > 0, click: () => { const list = lastTabs; lastTabs = []; for (const t of list) createTab({ ...t, background: true, load: false, restored: true }); } },
    { label: 'Histórico', accelerator: 'Ctrl+H', click: openHistoryPage },
    { label: 'Downloads', accelerator: 'Ctrl+J', click: () => openPage('downloads') },
    { label: 'Favoritos', accelerator: 'Ctrl+Shift+O', click: () => openPage('favorites') },
    { label: 'Mostrar barra de favoritos', accelerator: 'Ctrl+Shift+B', type: 'checkbox', checked: prefs.favBar, click: (i) => commands.setting({ name: 'favBar', value: i.checked }) },
    { label: 'Configurações e temas', accelerator: 'Ctrl+,', click: () => openPage('settings') },
    { label: 'Localizar na página', accelerator: 'Ctrl+F', enabled: !!active()?.url, click: () => toUi('open-find') },
    { label: 'Imprimir…', accelerator: 'Ctrl+P', enabled: !!live(active()), click: () => live(active())?.print() },
    { type: 'separator' },
    { label: 'Aumentar zoom', accelerator: 'Ctrl+Plus', click: () => zoom(0.5) },
    { label: 'Diminuir zoom', accelerator: 'Ctrl+-', click: () => zoom(-0.5) },
    { label: 'Tamanho normal', accelerator: 'Ctrl+0', click: () => zoom(0) },
    { type: 'separator' },
    { label: 'Tela cheia', accelerator: 'F11', type: 'checkbox', checked: win.isFullScreen(), click: () => win.setFullScreen(!win.isFullScreen()) },
    { label: 'Instalar no menu do sistema', visible: !!installer.pending(), click: () => installer.run(win) },
    { label: 'Tornar navegador padrão', visible: process.platform === 'linux', click: makeDefault },
    { type: 'separator' },
    { label: 'Minimizar', click: () => win.minimize() },
    { label: win.isMaximized() || win.isFullScreen() ? 'Restaurar janela' : 'Maximizar', click: toggleMaximize },
    ...(windows.length > 1 ? [{ label: 'Fechar esta janela', click: () => win.close() }] : []),
    { label: 'Fechar o navegador', click: closeAll },
    { label: 'Sair e liberar a memória', visible: prefs.standby, click: () => { leaving = true; closeAll(); } },
  ]).popup({ window: win }); },
  downloads: () => openPage('downloads'),
  downloadAct: ({ id, act } = {}) => downloads.act(Number(id), String(act), push),
  clearDownloads: () => downloads.clear(push),
  downloadFolder: () => downloads.openFolder(prefs.downloadDir),
  makeDefault: () => makeDefault(),
  login: ({ user, password } = {}) => answerLogin(user, password),
  quit: () => cur().win.close(), // o X da barra fecha só esta janela; a última fecha o navegador
  detachTab: (d) => detachTab(d),
  newTab: () => createTab(),
  closeTab: (id) => closeTab(id),
  activate: (id) => activate(id),
  back: () => go(-1), forward: () => go(1), reload: () => reload(),
  stop: () => live(active())?.stop(),
  find: ({ text, next, forward }) => {
    const wc = live(active());
    if (!wc) return;
    if (text) wc.findInPage(String(text), { findNext: !next, forward: forward !== false });
    else wc.stopFindInPage('clearSelection');
  },
  closeFind: () => { const wc = live(active()); wc?.stopFindInPage('keepSelection'); wc?.focus(); },
};
ipcMain.on('cmd', (e, name, arg) => {
  const w = uiOf(e.sender);
  if (w && Object.hasOwn(commands, name)) { here = w; commands[name](arg); }
});
ipcMain.handle('prebusca', () => prefs.speed !== 'desligado');
ipcMain.on('sessao', (e) => {
  const p = preOf(e.sender);
  const mine = p && e.senderFrame === e.sender.mainFrame && originOf(e.senderFrame?.url) === originOf(p.url);
  e.returnValue = mine ? p.store : null;
  if (mine) p.store = null;
});
// Abre escondidas as páginas das sugestões, a mais provável primeiro.
function typedAhead(urls, sure, replace = true) {
  const list = sure ? [...new Set(urls.filter((u) => u && isSafeVisit(u)))].slice(0, Math.max(1, poolLimit() - 1)) : [];
  if (replace) dropKind('digitar', new Set(list));
  list.forEach((url, i) => prerender(url, { kind: 'digitar', delay: i || !replace ? 150 + 120 * i : 60 }));
}
// Pesquisas prontas: o que você digitou (quando parece pesquisa, e não endereço) e o que o Google prevê que você vai digitar.
// Cada uma é uma pesquisa de verdade, então há um teto por minuto.
const SEARCHES_PER_MINUTE = 15;
let searchTimes = [], searchPause = 0;
const plain = (q) => q.trim().replace(/\s+/g, ' ').toLowerCase();
function queryOf(url) {
  const raw = url.startsWith(SEARCH) ? url.slice(SEARCH.length) : '&';
  if (/[&#+]/.test(raw)) return null; // link de uma página, com outros filtros: não é a mesma pesquisa
  try { return plain(decodeURIComponent(raw)); } catch { return null; }
}
// Maiúsculas e espaços a mais não mudam a pesquisa: usa a que já está pronta.
function readySearch(url) {
  const q = queryOf(url);
  if (q === null || pool.has(url)) return url;
  for (const [u, p] of pool) if (!p.failed && queryOf(u) === q) return u;
  return url;
}
function searchAhead(text, delay) {
  const url = SEARCH + encodeURIComponent(text.trim()), q = plain(text);
  if ([...pool.keys(), ...waiting.keys()].some((u) => queryOf(u) === q)) return;
  if (!turbo.on('pesquisa') || Date.now() < searchPause || !poolLimit()) return;
  const turn = { kind: 'pesquisa', at: Date.now() };
  waiting.set(url, turn);
  // Só conta no teto a que sobreviveu à espera: quem ainda está digitando troca de texto antes disso.
  turn.timer = setTimeout(() => {
    if (waiting.get(url) !== turn) return;
    waiting.delete(url);
    searchTimes = searchTimes.filter((t) => Date.now() - t < 60000);
    if (searchTimes.length >= SEARCHES_PER_MINUTE) return;
    searchTimes.push(Date.now());
    prerender(url, { kind: 'pesquisa', delay: 0 });
  }, delay);
}
// Continuam prontas só as que ainda começam com o texto digitado.
function keepSearches(t) {
  const q = plain(t);
  dropKind('pesquisa', new Set([...pool.keys(), ...waiting.keys()].filter((u) => { const x = queryOf(u); return x !== null && (x === q || (pool.has(u) && x.startsWith(q))); })));
}
const looksSearch = (t) => canAsk(t) && prefs.suggestions && toUrl(t)?.startsWith(SEARCH) && !named(t) && !hist.complete(t) && !popular(t);
// Previsões do Google. Não envia o que parece endereço completo, e-mail, senha ou documento.
const canAsk = (t) => t.length >= 2 && t.length <= 60 && !/[@/\\]|https?:|\d{5,}/i.test(t) && !(/\d/.test(t) && /[A-Z]/.test(t) && !/\s/.test(t));
const asked = new Map();
async function askGoogle(t) {
  if (asked.has(t)) return asked.get(t);
  const none = { sites: [], searches: [] };
  try {
    const res = await session.fromPartition('sugestoes').fetch(`https://suggestqueries.google.com/complete/search?client=chrome&hl=pt-BR&q=${encodeURIComponent(t)}`, { credentials: 'omit', signal: AbortSignal.timeout(1500) });
    if (!res.ok) return none;
    const type = /charset=([\w-]+)/i.exec(res.headers.get('content-type') || '')?.[1] || 'utf-8';
    const [, texts, names, , info] = JSON.parse(new TextDecoder(type).decode(await res.arrayBuffer()));
    const kinds = info?.['google:suggesttype'] || [], out = { sites: [], searches: [] };
    texts.forEach((x, i) => {
      if (typeof x !== 'string') return;
      if (kinds[i] === 'NAVIGATION') { if (isWebUrl(x)) out.sites.push({ kind: 'site', title: String(names?.[i] || originOf(x)).slice(0, 80), url: new URL(x).href, host: new URL(x).host.replace(/^www\./, '') }); }
      else if (x.toLowerCase() !== t.toLowerCase()) out.searches.push({ kind: 'search', title: x.slice(0, 120), url: '' });
    });
    out.sites.splice(2); out.searches.splice(4);
    if (asked.size > 300) asked.clear();
    asked.set(t, out);
    return out;
  } catch { return none; }
}
async function clearHistoryDialog() {
  const { response } = await dialog.showMessageBox(cur().win, {
    type: 'warning', message: 'Apagar o histórico de quando?', detail: 'Isso não pode ser desfeito. Logins e abas abertas continuam.',
    buttons: ['Cancelar', 'Última hora', 'Hoje', 'Últimos 7 dias', 'Tudo'], defaultId: 0, cancelId: 0,
  });
  if (response === 1) hist.removeSince(Date.now() - 3600000);
  if (response === 2) hist.removeSince(new Date().setHours(0, 0, 0, 0));
  if (response === 3) hist.removeSince(Date.now() - 7 * 86400000);
  if (response === 4) hist.clear();
  if (response) { closedTabs.length = 0; lastTabs = []; asked.clear(); }
  topCache = null;
}
let typedNow = '';
const queries = {
  suggest: (text) => {
    const t = String(text).slice(0, 500).trim();
    typedNow = t.slice(0, 80).trim();
    const app = named(t);
    const best = app ? null : hist.complete(t) || popular(t);
    preconnect(app ? app.url : best ? best.origin : toUrl(t));
    if (t) quitLikely();
    if (!t) { dropKind('digitar'); dropKind('pesquisa'); return { best, app, items: [] }; }
    const liked = t.length < 2 ? [] : favs.match(t, 3).filter((it) => it.url !== app?.url).map((it) => ({ ...it, kind: 'favorite' }));
    const seen = [...liked, ...hist.match(t).filter((it) => it.url !== app?.url && !liked.some((f) => f.url === it.url))].slice(0, 5);
    const known = guesses(t).filter((g) => g.url !== app?.url && !seen.some((it) => it.url === g.url));
    const items = [...(app ? [{ ...app, kind: 'app' }] : []), ...seen, ...known];
    keepSearches(t);
    if (t.length >= 3 && looksSearch(t)) searchAhead(t, 300);
    typedAhead([best && best.origin + '/', ...items.map((it) => it.url)], t.length >= 2 || best?.visits >= 5);
    return { best, items: [...items, { kind: 'search', title: t, url: '' }], more: prefs.suggestions && canAsk(t) };
  },
  previsoes: async (text) => {
    const t = String(text).slice(0, 80).trim();
    if (!prefs.suggestions || !canAsk(t)) return { sites: [], searches: [] };
    const r = await askGoogle(t);
    if (t !== typedNow) return r; // já digitou outra coisa
    typedAhead(r.sites.map((it) => it.url), true, false);
    // Uma palavra só que combina com um site: o Enter vai para ele, não para a pesquisa.
    if (r.sites.length && !/\s/.test(t)) dropKind('pesquisa');
    else if (t.length >= 4 && looksSearch(t)) {
      const room = onBattery() ? 1 : Math.min(3, poolLimit() - 2);
      r.searches.filter((it) => plain(it.title).startsWith(plain(t))).slice(0, Math.max(0, room)).forEach((it, i) => searchAhead(it.title, 150 * i));
    }
    return r;
  },
  top: () => {
    if (!prefs.showSites) return [];
    const shown = (it) => !prefs.hiddenSites.includes(it.url);
    const seen = topSites().map((it) => ({ ...it, title: siteLabel(it.title) }));
    const extra = STARTERS.filter(([, url]) => !seen.some((it) => it.url === url)).map(([title, url]) => ({ title, url, icon: '' }));
    return [...seen, ...extra].filter(shown).slice(0, 8);
  },
  history: (q = {}) => {
    const days = { hoje: 0, semana: 6, mes: 29 }[q.period];
    const since = days === undefined ? 0 : new Date().setHours(0, 0, 0, 0) - days * 86400000;
    const skip = Math.max(0, Math.trunc(q.skip) || 0);
    const text = String(q.text || '').slice(0, 200);
    return q.view === 'sites' ? hist.sites({ text, since, skip }) : hist.list({ text, since, skip, host: String(q.host || '') });
  },
  removeSite: async (host) => {
    const { response } = await dialog.showMessageBox(cur().win, { type: 'question', message: `Apagar o histórico de ${host}?`, detail: 'Isso não pode ser desfeito. O login no site continua.', buttons: ['Cancelar', 'Apagar'], defaultId: 0, cancelId: 0 });
    if (response === 1) { hist.removeSite(String(host)); topCache = null; }
  },
  settings: () => ({ ...Object.fromEntries(Object.keys(OPTIONS).map((k) => [k, prefs[k]])), themes: prefs.themes, startPage: prefs.startPage, startSet: prefs.startSet, bar: BAR, dns: prefs.dns, dnsList: Object.entries(DNS).map(([id, [label]]) => [id, label]), hidden: prefs.hiddenSites.length, version: app.getVersion(), canUpdate: !!updater.kind, machine: hw.summary(), downloadDir: downloads.folder(prefs.downloadDir), customDir: !!prefs.downloadDir }),
  // Endereços de abertura, um por linha. Devolve o que ficou gravado e o que não é endereço.
  saveStart: ({ kind, text } = {}) => {
    const good = [], bad = [];
    for (const raw of String(text || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 50)) {
      const url = named(raw)?.url || toUrl(raw);
      if (url && !url.startsWith(SEARCH)) good.push(url); else bad.push(raw);
    }
    if (kind === 'pagina') setPref('startPage', good[0] || ''); else if (kind === 'conjunto') setPref('startSet', good);
    return { good, bad };
  },
  checkUpdate: () => updater.check(),
  openNow: () => cur().tabs.map((t) => t.url).filter(isWebUrl),
  favorites: (text) => (String(text || '').trim() ? favs.match(String(text).trim(), 1000) : favs.all()),
  editFavorite: ({ url, title, to } = {}) => { const ok = favs.edit(url, title || '', String(to || '').trim()); push(); return ok; },
  removeTheme: async (id) => {
    const theme = prefs.themes.find((t) => t.id === id);
    if (!theme) return;
    const { response } = await dialog.showMessageBox(cur().win, { type: 'question', message: `Apagar o tema ${theme.name}?`, detail: 'Isso não pode ser desfeito.', buttons: ['Cancelar', 'Apagar'], defaultId: 0, cancelId: 0 });
    if (response !== 1) return;
    setPref('themes', prefs.themes.filter((t) => t.id !== id));
    if (prefs.color === id) setPref('color', 'areia');
    push();
  },
  clearData: async () => {
    const { response } = await dialog.showMessageBox(cur().win, {
      type: 'warning', message: 'Limpar cookies e dados dos sites?', detail: 'Você vai sair de todas as contas, inclusive Google e WhatsApp. O histórico continua. Isso não pode ser desfeito.',
      buttons: ['Cancelar', 'Limpar'], defaultId: 0, cancelId: 0,
    });
    if (response !== 1) return false;
    dropPre();
    const web = session.fromPartition('persist:web');
    await web.clearStorageData(); await web.clearCache();
    return true;
  },
  clearHistory: () => clearHistoryDialog(),
  hits: () => hits.summary(),
  clearHits: () => { hits.clear(); return hits.summary(); },
  downloadList: () => downloads.all(),
  // Escolher a pasta dos downloads. Devolve a pasta em uso.
  chooseDownloadDir: async () => {
    const r = await dialog.showOpenDialog(cur().win, { title: 'Pasta dos downloads', defaultPath: downloads.folder(prefs.downloadDir), properties: ['openDirectory', 'createDirectory'] });
    if (!r.canceled && r.filePaths[0]) setPref('downloadDir', r.filePaths[0]);
    return downloads.folder(prefs.downloadDir);
  },
  resetDownloadDir: () => { setPref('downloadDir', ''); return downloads.folder(''); },
};
ipcMain.handle('query', (e, name, arg) => {
  const w = uiOf(e.sender);
  if (!w || !Object.hasOwn(queries, name)) return null;
  here = w;
  return queries[name](arg);
});

// ---------- permissões ----------
const AUTO_ALLOW = new Set(['persistent-storage', 'fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const ASK = { 'media-audio': 'usar o microfone', 'media-video': 'usar a câmera', geolocation: 'saber sua localização', notifications: 'enviar notificações' };
const decisions = new Map(); // valem até fechar o navegador
const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };
// Microfone e câmera são decisões separadas: liberar um não libera o outro.
const wants = (perm, types) => (perm !== 'media' ? [perm] : (types?.length ? types : ['audio', 'video']).map((t) => `media-${t}`));

function setupPermissions(ses) {
  ses.setPermissionCheckHandler((_wc, perm, origin, details) =>
    AUTO_ALLOW.has(perm) || wants(perm, ['audio', 'video'].includes(details?.mediaType) ? [details.mediaType] : null).every((k) => decisions.get(`${originOf(origin)} ${k}`) === true));
  let line = Promise.resolve(), leaving = false; // um pedido por vez: o segundo aproveita a resposta do primeiro
  ses.setPermissionRequestHandler(async (wc, perm, cb, details) => {
    if (wc && preOf(wc)) return cb(false);
    if (AUTO_ALLOW.has(perm)) return cb(true);
    const win = () => (tabOf(wc)?.w || cur()).win;
    // E-mail, chamadas, torrents: o link é de outro programa. Pergunta sempre, uma vez de cada.
    if (perm === 'openExternal') {
      const url = String(details.externalURL || '');
      if (leaving || !url) return cb(false);
      leaving = true;
      try {
        const { response } = await dialog.showMessageBox(win(), { type: 'question', message: 'Abrir este link em outro programa?', detail: `${originOf(details.requestingUrl)} quer abrir:\n${url.length > 200 ? url.slice(0, 200) + '…' : url}`, buttons: ['Cancelar', 'Abrir'], defaultId: 0, cancelId: 0 });
        cb(response === 1);
      } finally { leaving = false; }
      return;
    }
    const kinds = wants(perm, details.mediaTypes);
    if (!kinds.every((k) => ASK[k])) return cb(false);
    const origin = originOf(details.securityOrigin || details.requestingUrl);
    line = line.then(async () => {
      const open = kinds.filter((k) => !decisions.has(`${origin} ${k}`));
      if (open.length) {
        const { response } = await dialog.showMessageBox(win(), {
          type: 'question', message: `${origin} quer ${open.map((k) => ASK[k]).join(' e ')}`, buttons: ['Bloquear', 'Permitir'], defaultId: 0, cancelId: 0,
        });
        for (const k of open) decisions.set(`${origin} ${k}`, response === 1);
      }
      const ok = kinds.every((k) => decisions.get(`${origin} ${k}`));
      const tab = tabOf(wc);
      if (ok && tab && perm !== 'notifications') tab.usesDevices = true;
      cb(ok);
    }).catch(() => cb(false));
  });
}

const GOOGLE_LOGIN = ['accounts.google.com', 'accounts.youtube.com'];
const UA = { full: '', plain: '' };
const uaFor = (url) => (GOOGLE_LOGIN.some((h) => url.startsWith(`https://${h}/`)) ? UA.full : UA.plain);
// Vale para abas e popups.
// Sites que pedem usuário e senha pelo próprio navegador (roteadores, intranets). Um pedido por vez.
const logins = [];
function showLogin() {
  const q = logins[0];
  if (q?.tab && !shown(q.tab)) activate(q.tab.id);
  const w = q?.tab?.w || cur();
  if (w) toUi('login', q ? { host: q.host, proxy: q.proxy, safe: q.safe } : null, w);
}
function answerLogin(user, password) {
  const q = logins.shift();
  if (!q) return;
  if (typeof user === 'string') q.reply(user, String(password ?? '')); else q.reply();
  showLogin();
  if (!logins.length) live(active())?.focus();
}
app.on('login', (e, wc, details, info, reply) => {
  e.preventDefault();
  const hidden = wc && preOf(wc);
  if (hidden) { hidden.failed = true; return reply(); }
  const tab = tabOf(wc);
  logins.push({ tab, reply, proxy: info.isProxy, host: `${info.host}${[80, 443].includes(info.port) ? '' : ':' + info.port}`, safe: details.url.startsWith('https:') || /^(localhost|127\.0\.0\.1)$/.test(info.host) });
  wc?.once('destroyed', () => { const i = logins.findIndex((l) => l.reply === reply); if (i >= 0) { logins.splice(i, 1); if (!quitting) showLogin(); } });
  if (logins.length === 1) showLogin();
});

app.on('web-contents-created', (_e, wc) => {
  wc.on('did-start-navigation', (d) => {
    // Outra página vai abrir nesta aba: o que estava sendo preparado não pode disputar rede e processador com ela.
    if (d.isMainFrame && !d.isSameDocument && live(active()) === wc) dropOthers(d.url);
    if (!d.isMainFrame || d.isSameDocument || !UA.full || wc.session !== session.fromPartition('persist:web')) return;
    if (wc.getUserAgent() !== uaFor(d.url)) wc.setUserAgent(uaFor(d.url));
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (uiOf(wc) || preOf(wc)) return { action: 'deny' };
    // Popups de verdade (login com Google etc.) precisam manter a ligação com a página.
    if (disposition === 'new-window' && (isWebUrl(url) || url === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: { parent: (tabOf(wc)?.w || cur()).win, icon: falconIcon(), width: 520, height: 680, autoHideMenuBar: true, webPreferences: WEB_PREFS } };
    }
    if (isWebUrl(url)) {
      createTab({ url, background: disposition === 'background-tab', after: tabOf(wc) });
    }
    return { action: 'deny' };
  });
  wc.on('did-create-window', (child) => {
    // Popup não tem barra de endereço: o título mostra sempre o site real.
    const show = () => child.setTitle(originOf(child.webContents.getURL()) || 'Popup');
    child.on('page-title-updated', (e) => { e.preventDefault(); show(); });
    child.webContents.on('did-navigate', show);
    show();
  });
});

// ---------- início ----------
// Onde a janela abre: como foi fechada, maximizada ou em tela cheia.
function startPlace(area) {
  const last = prefs.janela;
  const size = (v) => Number.isInteger(v) && Math.abs(v) < 20000;
  const ok = last && [last.x, last.y, last.width, last.height].every(size) && last.width >= 480 && last.height >= 320;
  // Só volta ao lugar antigo se a faixa das abas ainda cair em alguma tela ligada.
  const seen = ok && screen.getAllDisplays().some(({ workArea: d }) => last.x + last.width > d.x + 80 && last.x < d.x + d.width - 80 && last.y >= d.y - 10 && last.y < d.y + d.height - 40);
  const bounds = seen ? { x: last.x, y: last.y, width: last.width, height: last.height } : { width: Math.round(area.width * 0.8), height: Math.round(area.height * 0.85) };
  const full = !process.env.NAV_JANELA && (prefs.windowMode === 'cheia' || (prefs.windowMode === 'ultima' && !!last?.full));
  return { bounds, full, max: prefs.windowMode === 'maximizada' || !seen || !!last.max };
}
// ---------- janelas ----------
const startColor = () => prefs.themes.find((t) => t.id === prefs.color)?.bg || prefs.color === 'void' ? prefs.themes.find((t) => t.id === prefs.color)?.bg || '#000' : nativeTheme.shouldUseDarkColors ? '#131315' : '#f8f7f5';
// Abre uma janela com a sua barra. As abas entram depois (createTab com w, ou moveTo).
function makeWindow(bounds = {}) {
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BaseWindow({ width: Math.min(1280, area.width), height: Math.min(820, area.height), minWidth: 480, minHeight: 320, title: 'Falcon', icon: falconIcon(), backgroundColor: startColor(), ...bounds, frame: false });
  const ui = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'ui/preload.js'), sandbox: true, contextIsolation: true, spellcheck: false, v8CacheOptions: 'bypassHeatCheck' } });
  const w = { win, ui, tabs: [], activeId: null, pageFullscreen: false, wasFullscreen: false, overlay: 0, pushTimer: null, lastPush: 0 };
  windows.push(w);
  here = w;
  win.contentView.addChildView(ui);
  ui.webContents.on('will-navigate', (e) => e.preventDefault());
  ui.webContents.on('before-input-event', (e, input) => { here = w; shortcut(e, input); });
  ui.webContents.on('context-menu', (_e, p) => { if (p.isEditable) Menu.buildFromTemplate(editItems(ui.webContents, p)).popup({ window: win }); });
  ui.webContents.on('before-mouse-event', (e, mouse) => { here = w; sideButtons(e, mouse); });
  win.on('focus', () => { here = w; });
  win.on('resize', () => layout(w));
  for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore']) win.on(name, () => { layout(w); push(w); });
  win.on('leave-full-screen', () => { if (w.pageFullscreen) { w.pageFullscreen = false; layout(w); } });
  win.on('close', (e) => {
    if (quitting) return;
    // Outra janela continua aberta: esta fecha sozinha, com as abas dela.
    if (windows.length > 1 && !closingAll) {
      for (const tab of [...w.tabs]) { remember(tab); destroyView(tab); [...tab.back, ...tab.fwd].forEach(unload); }
      w.tabs = [];
      return;
    }
    if (canRest()) { e.preventDefault(); return rest(); } // downloads continuam
    const n = downloads.active().length;
    if (n && dialog.showMessageBoxSync(win, { type: 'question', message: n > 1 ? `${n} downloads ainda não terminaram` : 'Um download ainda não terminou', detail: 'Fechar agora cancela.', buttons: ['Continuar baixando', 'Fechar mesmo assim'], defaultId: 0, cancelId: 0 }) === 0) { closingAll = leaving = false; updater.setRestart(false); return e.preventDefault(); }
    savePlace(w);
    quitting = true; writeSession(); dropPre(); if (spare) spare.webContents.close();
    if (windows.length > 1) setImmediate(() => app.quit()); // fecha as outras janelas também
  });
  win.on('closed', () => {
    const i = windows.indexOf(w);
    if (i >= 0) windows.splice(i, 1);
    if (here === w) here = windows[0] || null;
    if (!ui.webContents.isDestroyed()) ui.webContents.close();
    if (!quitting) { push(); saveSession(); }
  });
  w.ready = ui.webContents.loadFile(path.join(__dirname, 'ui/index.html'));
  layout(w);
  return w;
}
function newWindow() {
  const { x, y, width, height } = cur().win.getNormalBounds();
  const w = makeWindow({ x: x + 32, y: y + 32, width, height });
  createTab({ w });
  w.win.focus();
}
// Lugar e tamanho da janela, para a próxima abertura.
function savePlace({ win, pageFullscreen }) {
  if ((!win.isMinimized() && !pageFullscreen) || !prefs.janela) setPref('janela', { ...win.getNormalBounds(), max: win.isMaximized(), full: win.isFullScreen() });
}
// "Fechar o navegador": todas as janelas de uma vez.
function closeAll() {
  const w = cur();
  if (!w) return;
  closingAll = true;
  w.win.close();
}
// Leva a aba, com as páginas guardadas para Voltar e Avançar, para outra janela.
function moveTo(tab, to, index = to.tabs.length) {
  const from = tab.w;
  if (from === to) return;
  for (const view of [tab.view, ...[...tab.back, ...tab.fwd].map((e) => e.view)]) {
    if (!view) continue;
    unparent(view);
    view.setVisible(false);
    to.win.contentView.addChildView(view);
  }
  takeOut(tab);
  tab.w = to;
  to.tabs.splice(Math.max(0, Math.min(index, to.tabs.length)), 0, tab);
  here = to;
  activate(tab.id);
  layout(); push(); saveSession();
}
// Aba solta fora da faixa: cai na faixa de outra janela do Falcon ou vira uma janela nova ali.
function detachTab({ id, x, y } = {}) {
  const tab = findTab(id);
  if (!tab || !Number.isFinite(x) || !Number.isFinite(y)) return;
  x = Math.round(x); y = Math.round(y);
  const target = windows.find((w) => {
    if (w === tab.w || w.win.isMinimized() || !w.win.isVisible()) return false;
    const b = w.win.getContentBounds();
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + prefs.barSize;
  });
  if (target) {
    // Entra na posição em que foi solta, contando as abas da faixa da outra janela.
    const b = target.win.getContentBounds(), each = Math.min(220, Math.max(34, (b.width - 200) / (target.tabs.length + 1)));
    return moveTo(tab, target, Math.round((x - b.x - 8) / each));
  }
  if (tab.w.tabs.length < 2) return; // sozinha na janela: arrastar já é mover a janela
  const size = tab.w.win.getNormalBounds();
  const w = makeWindow({ x: x - 120, y: y - Math.round(prefs.barSize / 2), width: size.width, height: size.height });
  moveTo(tab, w);
  w.win.focus();
}

let lastTabs = []; // abas da última vez, quando o Falcon abre de outro jeito
function restoreTabs(argv = process.argv) {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(sessionFile(), 'utf8')); } catch { /* primeira execução */ }
  const list = (saved?.tabs || []).filter((t) => isWebUrl(t.url));
  const more = Array.isArray(saved?.more) ? saved.more : [];
  const fromArgs = argv.slice(1).filter(isWebUrl);
  let first = 0;
  if (prefs.start === 'continuar' || process.env.NAV_CONTINUAR) { // depois de atualizar, sempre volta de onde parou
    delete process.env.NAV_CONTINUAR;
    for (const t of list) createTab({ ...t, background: true, load: false, restored: true }); // só a ativa carrega
    first = saved?.active;
    // As outras janelas voltam também, cada uma com as suas abas.
    for (const m of more.slice(0, 20)) {
      const items = (Array.isArray(m?.tabs) ? m.tabs : []).filter((t) => isWebUrl(t?.url)).slice(0, 200);
      if (!items.length) continue;
      const b = m.bounds, ok = b && [b.x, b.y, b.width, b.height].every((v) => Number.isInteger(v) && Math.abs(v) < 20000) && b.width >= 480 && b.height >= 320;
      const w = makeWindow(ok ? { x: b.x, y: b.y, width: b.width, height: b.height } : {});
      for (const t of items) createTab({ ...t, background: true, load: false, restored: true, w });
      activate((w.tabs[m.active] || w.tabs[0]).id);
    }
    here = windows[0];
  } else {
    lastTabs = [...list, ...more.flatMap((m) => (Array.isArray(m?.tabs) ? m.tabs : []).filter((t) => isWebUrl(t?.url)))]; // continuam ao alcance pelo menu
    // Aberto por um link de outro programa: mostra só o link.
    if (!fromArgs.length) for (const url of prefs.start === 'pagina' ? [prefs.startPage] : prefs.start === 'conjunto' ? prefs.startSet : []) if (isWebUrl(url)) createTab({ url, background: true, load: false });
  }
  const { tabs } = windows[0];
  if (fromArgs.length) fromArgs.forEach((url) => createTab({ url }));
  else if (tabs.length) activate((tabs[first] || tabs[0]).id);
  else createTab();
}

// ---------- prontidão ----------
// Fechar a última janela só a esconde: as páginas saem da memória e o programa fica pronto para abrir de novo.
let resting = false, leaving = false, forgetting = null;
let needsRestart = false; // opções que só valem num programa novo
// Muda quando uma versão nova é instalada por cima. Dentro do .asar as datas não valem: olha o próprio arquivo.
const disk = require('original-fs');
const packed = __dirname.split(/(?<=\.asar)/)[0];
const parts = [process.env.APPIMAGE, process.execPath, ...(packed.endsWith('.asar') ? [packed] : ['main.js', 'ui/ui.js', '../package.json'].map((f) => path.join(__dirname, f)))].filter(Boolean);
const stamp = () => parts.map((f) => { try { const s = disk.statSync(f); return `${s.ino}:${s.mtimeMs}`; } catch { return ''; } }).join();
const born = stamp();
const canRest = () => prefs.standby && !leaving && !needsRestart && freeMem() > 2.5e9 && tier() !== 'modesto' && updater.state.status !== 'pronta' && !installer.migrating() && (!process.env.NAV_JANELA || !!process.env.NAV_PRONTIDAO);
function rest() {
  const main = windows[0], { win } = main;
  savePlace(main);
  writeSession(); dropPre(); hits.save();
  clearTimeout(saveTimer);
  resting = true; closingAll = false;
  // Solta e esconde juntos: escondida maximizada, a janela perderia o tamanho que tinha antes.
  if (win.isFullScreen()) win.setFullScreen(false);
  if (win.isMaximized()) win.unmaximize();
  win.hide();
  for (const t of allTabs()) { destroyView(t); [...t.back, ...t.fwd].forEach(unload); }
  for (const w of windows) Object.assign(w, { tabs: [], activeId: null, pageFullscreen: false, overlay: 0 });
  for (const w of BaseWindow.getAllWindows()) if (w !== win) w.destroy(); // outras janelas e popups
  here = main;
  closedTabs.length = 0; decisions.clear();
  if (prefs.keep === 'sair') { hist.clear(); topCache = null; }
  // Como ao sair de verdade: o que o site pediu para durar só até fechar é esquecido.
  const web = session.fromPartition('persist:web');
  web.clearAuthCache().catch(() => {});
  forgetting = web.cookies.get({}).then((all) => Promise.all(all.filter((c) => c.session).map((c) => web.cookies.remove(`http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`, c.name)))).catch(() => {});
}
async function comeBack(argv) {
  if (stamp() !== born && !downloads.active().length) return leave(argv); // há uma versão nova no disco
  await forgetting;
  if (!resting || quitting) return;
  resting = false;
  if (+prefs.keep) hist.removeBefore(Date.now() - prefs.keep * 86400000);
  lastTabs = [];
  const { win, ui } = windows[0];
  const { x, y, width, height, max, full } = prefs.janela;
  win.setBounds({ x, y, width, height });
  if (prefs.windowMode === 'maximizada' || max) win.maximize();
  restoreTabs(argv);
  win.show(); win.focus();
  if (!process.env.NAV_JANELA && (prefs.windowMode === 'cheia' || (prefs.windowMode === 'ultima' && full))) win.setFullScreen(true);
  here = windows[0];
  layout(); push(); live(active())?.focus();
}
// Sai de verdade; com argumentos, abre de novo em seguida. Instalado em pasta, quem abre é o atalho dela.
function leave(argv, image) {
  leaving = true;
  if (argv) {
    const launcher = path.join(installer.folder, 'navegador-leve');
    const bin = image || process.env.APPIMAGE || (process.execPath.startsWith(installer.folder + path.sep) && fs.existsSync(launcher) ? launcher : '');
    app.relaunch(bin ? { execPath: bin, args: argv.slice(1).filter(isWebUrl) } : { args: argv.slice(1) });
  }
  app.quit();
}
// Escondido, não segura memória que falta ao resto do computador nem adia uma atualização.
function checkRest() { if (resting && !downloads.active().length && (lowMemory() || updater.state.status === 'pronta' || stamp() !== born)) leave(); }

app.on('second-instance', (_e, argv, _cwd, other) => {
  const w = cur();
  if (!w) return;
  if (resting) {
    // Abriram outro Falcon (um AppImage mais novo, por exemplo): dá lugar a ele.
    if (other?.version && other.version !== app.getVersion() && !downloads.active().length) return leave(argv, other.image);
    return comeBack(argv);
  }
  if (w.win.isMinimized()) w.win.restore();
  w.win.focus();
  const urls = argv.slice(1).filter(isWebUrl);
  if (urls.length) urls.forEach((url) => createTab({ url }));
});

app.whenReady().then(async () => {
  if (!installer.safeToRun()) return app.exit(0);
  // A janela e a barra primeiro: o processo da barra sobe enquanto o resto se prepara.
  setVideo(prefs.videoCodec);
  const area = screen.getPrimaryDisplay().workAreaSize;
  const place = startPlace(area);
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gestos.js') }); // telas do Falcon
  const first = makeWindow({ ...place.bounds, fullscreen: place.full });
  if (place.max && !place.full) first.win.maximize();
  const web = session.fromPartition('persist:web');
  UA.full = web.getUserAgent();
  UA.plain = UA.full.replace(/ (Electron|navegador-leve)\/\S+/g, '').replace(/(Chrome\/\d+)[\d.]+/, '$1.0.0.0'); // versão reduzida, como todo Chromium
  web.setUserAgent(UA.plain);
  // Só o login do Google vê a identificação completa (com Electron): ele recusa quem se diz Chrome comum e não é.
  web.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'], types: ['mainFrame'] }, (d, cb) => {
    const ua = uaFor(d.url), wc = d.webContents;
    // Um site redirecionou para o login do Google: recomeça a página já com a identificação certa.
    // Trocar no meio do redirecionamento cancela a página ou derruba o navegador.
    if (ua === UA.full && d.method === 'GET' && wc && !wc.isDestroyed() && wc.getUserAgent() !== ua) {
      setImmediate(() => {
        if (wc.isDestroyed()) return;
        wc.setUserAgent(ua);
        wc.loadURL(d.url, d.referrer ? { httpReferrer: d.referrer } : {}).catch(() => {});
      });
      return; // a navegação antiga é cancelada pela nova
    }
    cb({ requestHeaders: { ...d.requestHeaders, 'User-Agent': ua } });
  });
  web.setSpellCheckerLanguages(['pt-BR', 'en-US']);
  setupPermissions(web);
  web.on('will-download', (e, item, wc) => {
    const hidden = wc && preOf(wc);
    if (hidden) { hidden.failed = true; return e.preventDefault(); }
    downloads.add(item, push, { dir: prefs.downloadDir, ask: prefs.askSave });
    // Aba aberta só para o download: não deixa uma página vazia para trás.
    const tab = tabOf(wc);
    if (tab && !wc.getURL() && (tab.w.tabs.length > 1 || windows.length > 1)) setImmediate(() => closeTab(tab.id));
  });
  hist = openHistory();
  downloads.load();
  favs = openFavorites();
  if (+prefs.keep) hist.removeBefore(Date.now() - prefs.keep * 86400000);
  if (prefs.keep === 'sair') hist.clear(); // caso a última saída não tenha sido normal
  web.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'page-preload.js') });
  web.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gestos.js') });
  // O DNS do Chromium avisa quais sites aceitam HTTP/3 já na primeira visita.
  if (turbo.on('dns')) applyDns();

  app.on('will-quit', () => { hits.save(); downloads.flush(); if (prefs.keep === 'sair') hist.clear(); hist.close(); updater.finish(); });
  layout();
  const uiReady = first.ready;

  // Carregar os filtros ocupa o programa por uns 70 ms. Feito antes, atrasava o primeiro desenho da barra.
  const painted = Promise.race([new Promise((r) => ipcMain.once('pintou', r)), uiReady.then(() => new Promise((r) => setTimeout(r, 150)))]);
  const { setupBlocker, holdUntil } = require('./blocker');
  const blockerReady = !turbo.on('bloqueio') ? Promise.resolve() : painted.then(() => setupBlocker(web, {
    onUpload: (wc) => uploads.set(wc, Date.now()),
    onBlocked: (wc) => {
      const tab = tabOf(wc);
      const hidden = preOf(wc);
      if (hidden) hidden.blocked++;
      if (tab) { tab.blocked++; if (shown(tab)) push(tab.w); }
    },
  })).then((b) => { blocker = b; push(); return b; }).catch((e) => console.error('Bloqueador indisponível:', e.message));

  // Até lá, o conteúdo das páginas espera, mas uma rede ruim não pode travar a abertura.
  if (turbo.on('bloqueio')) holdUntil(web, Promise.race([blockerReady, new Promise((r) => setTimeout(r, 4000))]));
  await uiReady;
  setTimeout(() => chooseVideo().catch(() => {}), 8000);
  restoreTabs();
  updater.start(push);
  const look = async () => { if (prefs.updates !== 'nunca' && await updater.check() === 'nova' && prefs.updates === 'auto') updater.download(); };
  setTimeout(look, process.env.NAV_ATUALIZAR ? 1500 : 20000);
  setInterval(look, 6 * 3600000);
  if (!process.env.NAV_JANELA) installer.offer(first.win, prefs, setPref);
  warmSpare();
  setInterval(() => allTabs().forEach((t) => [...t.back, ...t.fwd].forEach((e) => { if (Date.now() - e.at > (roomy() ? hw.plan().keepMin : Math.min(5, hw.plan().keepMin)) * 60000) unload(e); })), 60000);
  setInterval(() => allTabs().filter(canFreeze).forEach((t) => setFrozen(live(t), true)), Math.min(15000, FREEZE_AFTER));
  setInterval(checkRest, 5000);
  setInterval(relieve, Math.min(5000, SUSPEND_AFTER));
});

app.on('window-all-closed', () => app.quit());
// Saindo de vez (atualização, sistema desligando): guarda todas as janelas antes que elas fechem uma a uma.
app.on('before-quit', () => { if (windows.length && !quitting) { if (!resting) { savePlace(windows[0]); writeSession(); } quitting = true; dropPre(); } });
