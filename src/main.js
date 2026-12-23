'use strict';
require('node:module').enableCompileCache?.();
// Aberto por um terminal que depois fechou, um simples aviso no console viraria uma janela de erro.
for (const out of [process.stdout, process.stderr]) out.on('error', () => {});
const { app, BaseWindow, WebContentsView, Menu, clipboard, dialog, ipcMain, nativeTheme, screen, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { setupBlocker } = require('./blocker');
const { toUrl, isWebUrl, SEARCH } = require('./url');
const os = require('node:os');
const turbo = require('./turbo');
const { popular, popularOrigin, isGoto, isSafeLink, isLiveApp, named, siteLabel, STARTERS } = require('./sites');
const { openHistory } = require('./history');
const downloads = require('./downloads');
const installer = require('./instalar');
const { prefs, loadPrefs, setPref } = require('./prefs');

const TOP = 84; // abas + barra; mesmo valor no ui.css
const SUSPEND_AFTER = Number(process.env.NAV_SUSPEND_MS) || 10 * 60 * 1000;

if (process.env.NAV_USER_DATA) app.setPath('userData', process.env.NAV_USER_DATA);
Menu.setApplicationMenu(null);
// O AppImage altera o ambiente para si mesmo; programas abertos daqui (pasta, PDF) precisam do original.
if (process.env.APPDIR) {
  for (const name of ['PATH', 'XDG_DATA_DIRS', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) {
    const rest = (process.env[name] || '').split(':').filter((d) => d && !d.startsWith(process.env.APPDIR)).join(':');
    if (rest) process.env[name] = rest; else delete process.env[name];
  }
}
if (!app.requestSingleInstanceLock()) app.exit(0);
turbo.ramCache();
turbo.gpu();
loadPrefs();

const WEB_PREFS = { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:web',
  focusOnNavigation: false, additionalArguments: [`--nav-off=${process.env.NAV_OFF || ''}`, `--nav-video=${process.env.NAV_VIDEO || 'h264'}`] };

const FREEZE_AFTER = Number(process.env.NAV_FREEZE_MS) || 60 * 1000;
const uploads = new WeakMap(); // última vez que a página enviou um arquivo
const uploading = (wc) => Date.now() - (uploads.get(wc) || 0) < 5 * 60 * 1000;

let win, ui, blocker, hist;
let tabs = [];
let activeId = null;
let nextId = 1;
let pageFullscreen = false;
let wasFullscreen = false;
let quitting = false;
const closedTabs = [];
const sessionFile = () => path.join(app.getPath('userData'), 'abas.json');

const active = () => tabs.find((t) => t.id === activeId);
const live = (tab) => tab?.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;

// ---------- estado enviado para a interface ----------
let pushTimer = null;
function push() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (!win || ui.webContents.isDestroyed()) return;
    const cur = active();
    ui.webContents.send('state', {
      activeId, sites: `${prefs.showSites} ${prefs.hiddenSites.length}`,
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
      blocking: blocker ? blocker.isOn(cur?.url) : false,
      ready: !!blocker, download: downloads.summary(),
      page: cur?.page || '', theme: prefs.theme,
    });
  }, 30);
}

let saveTimer = null;
function saveSession() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSession, 1000);
}
function writeSession() {
  clearTimeout(saveTimer);
  const list = tabs.filter((t) => isWebUrl(t.url));
  const data = { tabs: list.map(({ url, title, icon }) => ({ url, title, icon })), active: list.indexOf(active()) };
  try {
    fs.writeFileSync(sessionFile() + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(sessionFile() + '.tmp', sessionFile());
  } catch (e) { console.error('Falha ao salvar abas:', e.message); }
}

// ---------- layout ----------
let overlay = 0; // altura das sugestões ou do pedido de senha, por cima da página
function placeUi() {
  const extra = overlay && active()?.url && !active().error && !pageFullscreen ? Math.min(400, overlay) : 0;
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height: extra ? TOP + extra : height });
}
// O Chromium não desenha páginas totalmente cobertas. A pré-aberta fica com 1 pixel no canto
// da janela, no tamanho real, para já estar desenhada quando for usada.
function placePre() {
  if (!pre) return;
  const { width, height } = win.getContentBounds();
  win.contentView.addChildView(pre.view);
  pre.view.setBounds({ x: width - 1, y: height - 1, width, height: Math.max(0, height - TOP) });
}
function layout() {
  const { width, height } = win.getContentBounds();
  placeUi();
  const top = pageFullscreen ? 0 : TOP;
  const tab = active();
  for (const t of tabs) {
    if (!t.view) continue;
    // Sem página (ou com erro), a interface por baixo fica visível.
    const show = t === tab && !t.error && !!t.url;
    t.view.setVisible(show);
    if (show) t.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }
}

// ---------- abas ----------
function createTab({ url = '', title = '', icon = '', background = false, load = true, after = null, page = '', restored = false } = {}) {
  const tab = {
    id: nextId++, url, title: title || url || (page ? 'Histórico' : 'Nova aba'), icon, view: null, history: null,
    loading: false, error: null, blocked: 0, lastActive: Date.now(),
    back: [], fwd: [], page, recorded: restored ? url : '', typed: false,
  };
  if (!url && !page) preconnect(SEARCH); // nova aba: deixa o buscador conectado
  const at = after ? tabs.indexOf(after) + 1 : tabs.length;
  tabs.splice(at, 0, tab);
  if (!background) activate(tab.id);
  else if (url && load) wake(tab);
  layout(); push(); saveSession();
  return tab;
}

function activate(id) {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) return;
  const prev = active();
  if (prev) prev.lastActive = Date.now();
  if (prev !== tab) live(prev)?.stopFindInPage('clearSelection');
  activeId = id;
  tab.lastActive = Date.now();
  live(tab)?.setAudioMuted(false);
  if (tab.url && !tab.view) wake(tab);
  setFrozen(live(tab), false);
  layout();
  if (tab.url && !tab.error) live(tab)?.focus();
  else { ui.webContents.focus(); if (!tab.page) ui.webContents.send('focus-address'); }
  push(); saveSession();
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [tab] = tabs.splice(i, 1);
  if (isWebUrl(tab.url)) closedTabs.push({ url: tab.url, title: tab.title, icon: tab.icon });
  if (closedTabs.length > 25) closedTabs.shift();
  destroyView(tab);
  [...tab.back, ...tab.fwd].forEach(unload);
  if (!tabs.length) createTab();
  else if (activeId === id) activate(tabs[Math.min(i, tabs.length - 1)].id);
  layout();
  push(); saveSession();
}

function destroyView(tab) {
  const view = tab.view;
  if (!view) return;
  tab.view = null;
  tab.loading = false;
  win.contentView.removeChildView(view);
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

// ---------- páginas guardadas para Voltar e Avançar ----------
// A pré-aberta entra no lugar da atual; a atual fica guardada, viva, para voltar na hora.
const KEEP_ALIVE = 2;
const historyOf = (wc) => ({ entries: wc.navigationHistory.getAllEntries(), index: wc.navigationHistory.getActiveIndex() });
function shelve(tab) {
  const wc = live(tab);
  const { view, url, title, icon, blocked, history, recorded } = tab;
  if (wc) {
    view.setVisible(false);
    wc.setAudioMuted(true);
    wc.executeJavaScript('document.querySelectorAll("video,audio").forEach((m) => m.pause())').catch(() => {})
      .then(() => { if (!tabs.some((t) => live(t) === wc) && !uploading(wc)) setFrozen(wc, true); });
  }
  tab.view = null;
  const entry = { view: wc ? view : null, history, url, title, icon, blocked, recorded, at: Date.now() };
  if (isLiveApp(url)) unload(entry); // guardada, ela impediria de abrir o aplicativo de novo
  return entry;
}
// Fecha a página guardada, mas mantém o histórico dela.
function unload(entry) {
  if (!entry.view) return;
  const wc = entry.view.webContents;
  if (!wc.isDestroyed()) entry.history = historyOf(wc);
  win.contentView.removeChildView(entry.view);
  if (!wc.isDestroyed()) wc.close();
  entry.view = null;
}
function trim(tab) {
  const all = [...tab.back, ...tab.fwd].filter((e) => e.view).sort((a, b) => b.at - a.at);
  all.slice(os.freemem() < 2e9 ? 0 : KEEP_ALIVE).forEach(unload);
}
function dropForward(tab) { tab.fwd.forEach(unload); tab.fwd = []; }
function unshelve(tab, entry) {
  if (entry.view && (entry.view.webContents.isDestroyed() || entry.view.webContents.isCrashed())) unload(entry);
  const { view, history, url, title, icon, blocked, recorded } = entry;
  Object.assign(tab, { view, history, url, title, icon, blocked, recorded, error: null, loading: false });
  if (view) { setFrozen(view.webContents, false); view.webContents.setAudioMuted(false); } else wake(tab);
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
  if (!wc || tab.id === activeId || tab.loading || tab.usesDevices || wc.isCurrentlyAudible() || uploading(wc)) return false;
  let u; try { u = new URL(tab.url); } catch { return false; }
  return !isLiveApp(tab.url) && decisions.get(`${u.origin} notifications`) !== true && Date.now() - tab.lastActive > FREEZE_AFTER;
}

function canSuspend(tab) {
  const wc = live(tab);
  return wc && tab.id !== activeId && !tab.loading && !tab.usesDevices &&
    !uploading(wc) && !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() && Date.now() - tab.lastActive > (os.freemem() < 1.5e9 ? Math.min(60000, SUSPEND_AFTER) : SUSPEND_AFTER);
}

// Mantém uma aba vazia já aberta na RAM, pronta para a próxima navegação.
let spare = null;
let spareTimer = null;
function warmSpare() {
  if (!turbo.on('aquecer')) return;
  clearTimeout(spareTimer);
  spareTimer = setTimeout(() => {
    if (spare || quitting || os.freemem() < 1.5e9) return;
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
  if (!origin || Date.now() - (warmed.get(origin) || 0) < 20000 || !turbo.on('preconexao')) return;
  if (warmed.size > 200) warmed.clear();
  warmed.set(origin, Date.now());
  session.fromPartition('persist:web').preconnect({ url: origin, numSockets: 1 });
}

function ensureView(tab) {
  if (tab.view) return tab.view.webContents;
  const view = (!tab.history && takeSpare()) || new WebContentsView({ webPreferences: WEB_PREFS });
  tab.view = view;
  win.contentView.addChildView(view);
  view.setVisible(false);
  wire(tab, view.webContents);
  return view.webContents;
}

// A janela abre na hora; só a primeira página espera o bloqueador ficar pronto.
let filterGate = null;
function whenFiltered(wc, load) {
  const run = () => { if (!wc.isDestroyed()) Promise.resolve(load()).catch(() => {}); }; // erros chegam por did-fail-load
  if (filterGate) filterGate.then(run); else run();
}

function wake(tab) {
  if (!tab.view && !tab.history && adopt(tab, tab.url)) return;
  const wc = ensureView(tab);
  const h = tab.history;
  tab.history = null;
  const url = tab.url;
  whenFiltered(wc, () => (h?.entries.length ? wc.navigationHistory.restore(h) : wc.loadURL(url)));
}

function navigate(input) {
  let url = named(input)?.url || toUrl(input);
  const tab = active();
  if (!url || !tab) return;
  // Vai direto ao endereço certo do site (com ou sem www) e evita um redirecionamento.
  const u = new URL(url);
  if (u.pathname === '/' && !u.search && !/^https?:/i.test(input.trim())) url = (hist.originOf(u.host) || popularOrigin(u.host) || u.origin) + '/';
  if (tab.page) Object.assign(tab, { page: '', url: '' });
  dropForward(tab);
  tab.typed = true;
  if (!adopt(tab, url)) {
    Object.assign(tab, { error: null, url, history: null });
    const wc = ensureView(tab);
    whenFiltered(wc, () => wc.loadURL(url));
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
  wire(tab, wc);
  wc.setAudioMuted(false);
  if (p.landed) landed(tab, p.landed, 200);
  trim(tab);
  return true;
}

// Pré-abre, fora da vista, a página que você provavelmente vai abrir.
let pre = null;
let preTimer = null;
let preNext = ''; // já agendada, esperando o atraso
const spaSites = new Set(['https://www.youtube.com', 'https://m.youtube.com', 'https://music.youtube.com']);
function dropPre() {
  clearTimeout(preTimer);
  preNext = '';
  const p = pre;
  pre = null;
  if (!p) return;
  win.contentView.removeChildView(p.view);
  if (!p.view.webContents.isDestroyed()) p.view.webContents.close();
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
function prerender(url, { delay = 60, referrer = '', from = null } = {}) {
  if (pre?.url === url || (url && preNext === url) || !turbo.on('preabrir')) return;
  dropPre();
  if (!url || !url.startsWith('https:') || isLiveApp(url) || url === active()?.url || os.freemem() < 2e9) return;
  preNext = url;
  preTimer = setTimeout(async () => {
    // Mesmo site: a página nova precisa da mesma sessão da aba (sessionStorage), como num clique normal.
    let store = null;
    // O link do Google só redireciona para outro site, que não usa a sessão da busca.
    if (from && !isGoto(url) && originOf(from.getURL()) === originOf(url)) {
      const timer = preTimer;
      store = await readStore(from);
      if (timer !== preTimer) return;
      if (quitting || from.isDestroyed() || store === null) { preNext = ''; return; }
    }
    preNext = '';
    const view = takeSpare() || new WebContentsView({ webPreferences: WEB_PREFS });
    const p = pre = { url, view, store, snapshot: store, landed: '', icon: '', blocked: 0, failed: false };
    const wc = view.webContents;
    placePre();
    view.setVisible(true);
    wc.setAudioMuted(true);
    // O Google esconde o destino: se era um desses aplicativos, desiste antes de ele abrir.
    wc.on('did-redirect-navigation', (d) => { if (d.isMainFrame && isLiveApp(d.url)) { p.failed = true; setImmediate(() => { if (pre === p) dropPre(); }); } });
    wc.on('did-navigate', (_e, to, code) => { p.landed = to; if (code >= 400) p.failed = true; });
    wc.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) p.failed = true; });
    wc.on('page-favicon-updated', (_e, icons) => { p.icon = goodIcon(icons); });
    whenFiltered(wc, () => wc.loadURL(url, referrer ? { httpReferrer: referrer } : {}));
    preTimer = setTimeout(() => { if (pre === p) dropPre(); }, 45000);
  }, delay);
}
function linkAhead(tab, wc, url, delay) {
  if (tab.id !== activeId) return;
  preconnect(url);
  if (!spaSites.has(originOf(tab.url)) && isSafeLink(tab.url, url)) prerender(url, { delay, referrer: originOf(tab.url) + '/', from: wc });
}
// O mouse está indo para este link.
ipcMain.on('mira', (e, url) => {
  const tab = active();
  if (typeof url === 'string' && isWebUrl(url) && live(tab) === e.sender && e.senderFrame === e.sender.mainFrame) linkAhead(tab, e.sender, url, 20);
});
function takePre(url) {
  if (!pre || pre.url !== url) return null;
  clearTimeout(preTimer);
  // store ainda aqui = a página não recebeu a sessão da aba; melhor carregar do jeito normal.
  if (pre.failed || pre.store || pre.view.webContents.isDestroyed()) { dropPre(); return null; }
  const p = pre;
  pre = null;
  return p;
}
const goodIcon = (icons) => icons.find((u) => /^(https:|data:image\/)/.test(u) && u.length < 20000) || '';

function landed(tab, url, code) {
  const wc = live(tab);
  Object.assign(tab, { url, title: wc.getTitle() || url });
  if (isWebUrl(url) && !isGoto(url) && url !== tab.recorded && !(code >= 400)) {
    hist.visit(url, tab.typed);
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

function makeDefault() {
  require('node:child_process').execFile('xdg-settings', ['set', 'default-web-browser', 'navegador-leve.desktop'], (err) => {
    dialog.showMessageBox(win, err
      ? { type: 'error', message: 'Não foi possível trocar o navegador padrão', detail: 'Instale o navegador pelo menu do sistema e tente de novo.' }
      : { type: 'info', message: 'Falcon agora é o navegador padrão', detail: 'Links de outros programas vão abrir aqui.' });
  });
}

function openHistoryPage() {
  const open = tabs.find((t) => t.page === 'history');
  if (open) activate(open.id); else createTab({ page: 'history' });
}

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
    live(tab)?.focus();
  }
  layout(); push();
}

function wire(tab, wc) {
  const mine = () => tab.view?.webContents === wc;
  wc.on('did-start-loading', () => { if (mine()) { tab.loading = true; push(); } });
  wc.on('did-stop-loading', () => { if (mine()) { tab.loading = false; push(); } });
  wc.on('did-navigate', (_e, url, code) => {
    if (!mine()) return;
    Object.assign(tab, { error: null, blocked: 0, icon: '' });
    landed(tab, url, code);
    if (tab.id === activeId) layout();
  });
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (!main || !mine()) return;
    // O site troca de página sozinho, sem carregar outra: pré-abrir ali seria desperdício.
    if (pre?.url === url) { spaSites.add(originOf(url)); dropPre(); }
    landed(tab, url);
  });
  wc.on('page-title-updated', (_e, title) => { if (mine()) { tab.title = title; if (isWebUrl(tab.url)) hist.title(tab.url, title); push(); saveSession(); } });
  wc.on('page-favicon-updated', (_e, icons) => {
    if (mine()) { tab.icon = goodIcon(icons); if (tab.icon && isWebUrl(tab.url)) hist.icon(tab.url, tab.icon); push(); }
  });
  wc.on('audio-state-changed', push);
  wc.on('update-target-url', (_e, url) => { if (mine()) linkAhead(tab, wc, url, 80); });
  // Clique num link já pré-aberto: troca de página em vez de carregar de novo.
  wc.on('will-navigate', (e) => {
    if (!e.isMainFrame) return;
    // Página guardada para o Voltar não navega sozinha: abriria uma segunda cópia do site, escondida.
    if (!mine()) return e.preventDefault();
    if (pre?.url === e.url && !pre.failed && !pre.store) {
      e.preventDefault();
      setImmediate(async () => {
        await syncStore(wc, pre);
        if (!mine() || wc.isDestroyed()) return;
        if (!adopt(tab, e.url)) wc.loadURL(e.url).catch(() => {});
        layout(); if (tab.id === activeId) live(tab)?.focus(); push();
      });
    }
    dropForward(tab);
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || !mine()) return; // -3 = navegação cancelada
    Object.assign(tab, { error: { code, desc }, url: url || tab.url, title: 'Erro ao abrir', loading: false });
    if (tab.id === activeId) layout();
    push();
  });
  wc.on('render-process-gone', (_e, d) => {
    if (!mine() || d.reason === 'clean-exit') return;
    tab.error = { code: d.reason, desc: 'A página parou de funcionar' };
    layout(); push();
  });
  wc.on('enter-html-full-screen', () => { if (tab.id === activeId) { pageFullscreen = true; wasFullscreen = win.isFullScreen(); win.setFullScreen(true); layout(); } });
  wc.on('leave-html-full-screen', () => { if (pageFullscreen) { pageFullscreen = false; if (!wasFullscreen) win.setFullScreen(false); layout(); } });
  wc.on('found-in-page', (_e, r) => ui.webContents.send('found', { current: r.activeMatchOrdinal, total: r.matches }));
  wc.on('context-menu', (_e, p) => contextMenu(tab, wc, p));
  wc.on('before-input-event', shortcut);
  wc.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', message: 'Sair desta página?', detail: 'As alterações podem não ter sido salvas.',
      buttons: ['Ficar', 'Sair'], defaultId: 0, cancelId: 0,
    });
    if (r === 1) e.preventDefault();
  });
}

function contextMenu(tab, wc, p) {
  const items = [];
  if (isWebUrl(p.linkURL)) items.push(
    { label: 'Abrir link em nova aba', click: () => createTab({ url: p.linkURL, background: true, after: tab }) },
    { label: 'Copiar endereço do link', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
  if (p.mediaType === 'image' && p.srcURL) items.push(
    { label: 'Salvar imagem…', click: () => wc.downloadURL(p.srcURL) },
    { label: 'Copiar imagem', click: () => wc.copyImageAt(p.x, p.y) }, { type: 'separator' });
  if (p.isEditable) items.push({ role: 'cut', label: 'Recortar' });
  if (p.isEditable || p.selectionText) items.push({ role: 'copy', label: 'Copiar' });
  if (p.isEditable) items.push({ role: 'paste', label: 'Colar' });
  if (!items.length) items.push(
    { label: 'Voltar', enabled: canBack(tab), click: () => go(-1) },
    { label: 'Avançar', enabled: canForward(tab), click: () => go(1) },
    { label: 'Recarregar', click: () => reload() });
  items.push({ type: 'separator' }, { label: 'Inspecionar', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(items).popup({ window: win });
}

// ---------- atalhos ----------
function cycle(step) {
  const i = tabs.indexOf(active());
  activate(tabs[(i + step + tabs.length) % tabs.length].id);
}
function zoom(step) {
  const wc = live(active());
  if (wc) wc.setZoomLevel(step === 0 ? 0 : Math.max(-5, Math.min(5, wc.getZoomLevel() + step)));
}
function toUi(channel, data) { ui.webContents.focus(); ui.webContents.send(channel, data); }

function shortcut(event, input) {
  if (input.type !== 'keyDown') return;
  const k = input.key.toLowerCase();
  const mod = `${input.control ? 'C' : ''}${input.shift ? 'S' : ''}${input.alt ? 'A' : ''}`;
  const map = {
    'C+t': () => createTab(), 'C+w': () => closeTab(activeId),
    'CS+t': () => { const t = closedTabs.pop(); if (t) createTab(t); },
    'C+h': () => openHistoryPage(),
    'C+l': () => toUi('focus-address'), 'C+f': () => toUi('open-find'),
    'C+r': () => reload(), '+f5': () => reload(), 'CS+r': () => reload(true),
    'C+tab': () => cycle(1), 'CS+tab': () => cycle(-1),
    'A+arrowleft': () => go(-1), 'A+arrowright': () => go(1),
    'C+=': () => zoom(0.5), 'C++': () => zoom(0.5), 'CS++': () => zoom(0.5), 'C+-': () => zoom(-0.5), 'C+0': () => zoom(0),
    '+f11': () => win.setFullScreen(!win.isFullScreen()),
    '+f12': () => live(active())?.toggleDevTools(),
  };
  let run = map[`${mod}+${k}`];
  if (!run && mod === 'C' && /^[1-9]$/.test(k)) run = () => activate((k === '9' ? tabs.at(-1) : tabs[k - 1])?.id);
  if (run) { event.preventDefault(); run(); }
}

// ---------- comandos vindos da interface ----------
const commands = {
  ready: () => push(),
  navigate: (text) => navigate(String(text)),
  openHistory: () => openHistoryPage(),
  search: (text) => navigate(SEARCH + encodeURIComponent(String(text))),
  hideSite: (url) => { if (isWebUrl(url)) { setPref('hiddenSites', [...new Set([...prefs.hiddenSites, url])]); push(); } },
  minimize: () => win.minimize(),
  openUrl: (url) => { if (isWebUrl(url)) navigate(url); },
  // Mouse em cima de uma aba suspensa: recarrega antes do clique, sem som. Sem clique, ela volta a dormir em 1 minuto.
  wakeTab: (id) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab || tab.view || !tab.url || tab.page || tab.error || id === activeId || os.freemem() < 2e9) return;
    tab.lastActive = Date.now() - Math.max(0, SUSPEND_AFTER - 60000);
    wake(tab);
    live(tab)?.setAudioMuted(true);
    push();
  },
  // Mouse parado num atalho ou numa sugestão.
  hint: (url) => { if (isWebUrl(url)) prerender(url); },
  removeHistory: (url) => hist.remove(String(url)),
  // Enquanto as sugestões estão abertas, a interface fica por cima da página.
  overlay: (open) => {
    overlay = Math.max(0, Number(open) || 0);
    if (overlay) win.contentView.addChildView(ui); else win.contentView.addChildView(ui, 0);
    placeUi();
    placePre();
  },
  menu: () => Menu.buildFromTemplate([
    { label: 'Nova aba', accelerator: 'Ctrl+T', click: () => createTab() },
    { label: 'Reabrir aba fechada', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => createTab(closedTabs.pop()) },
    { label: 'Histórico', accelerator: 'Ctrl+H', click: openHistoryPage },
    { label: 'Localizar na página', accelerator: 'Ctrl+F', enabled: !!active()?.url, click: () => toUi('open-find') },
    { type: 'separator' },
    { label: 'Aumentar zoom', accelerator: 'Ctrl+Plus', click: () => zoom(0.5) },
    { label: 'Diminuir zoom', accelerator: 'Ctrl+-', click: () => zoom(-0.5) },
    { label: 'Tamanho normal', accelerator: 'Ctrl+0', click: () => zoom(0) },
    { type: 'separator' },
    { label: 'Aparência', submenu: [
      ...[['dark', 'Tema escuro'], ['light', 'Tema claro'], ['system', 'Igual ao sistema']].map(([value, label]) => (
        { label, type: 'radio', checked: prefs.theme === value, click: () => { setPref('theme', value); push(); } })),
      { type: 'separator' },
      { label: 'Escurecer todos os sites (vale ao reabrir)', type: 'checkbox', checked: prefs.forceDark, click: (i) => setPref('forceDark', i.checked) },
    ] },
    { label: 'Nova aba', submenu: [
      { label: 'Mostrar sites mais visitados', type: 'checkbox', checked: prefs.showSites, click: (i) => { setPref('showSites', i.checked); push(); } },
      { label: 'Trazer de volta os sites removidos', enabled: prefs.hiddenSites.length > 0, click: () => { setPref('hiddenSites', []); push(); } },
    ] },
    { label: 'DNS', submenu: Object.entries(DNS).map(([id, [label]]) => (
      { label, type: 'radio', checked: prefs.dns === id, click: () => { prefs.dnsEscolhido = true; setPref('dns', id); applyDns(); } })) },
    { label: 'Tela cheia', accelerator: 'F11', type: 'checkbox', checked: win.isFullScreen(), click: () => win.setFullScreen(!win.isFullScreen()) },
    { label: 'Instalar no menu do sistema', visible: !!installer.pending(), click: () => installer.run(win) },
    { label: 'Tornar navegador padrão', visible: process.platform === 'linux', click: makeDefault },
    { type: 'separator' },
    { label: 'Minimizar', click: () => win.minimize() },
    { label: 'Fechar o navegador', click: () => win.close() },
  ]).popup({ window: win }),
  downloads: () => downloads.menu(win, push),
  login: ({ user, password } = {}) => answerLogin(user, password),
  quit: () => win.close(),
  newTab: () => createTab(),
  closeTab: (id) => closeTab(id),
  activate: (id) => activate(id),
  back: () => go(-1), forward: () => go(1), reload: () => reload(),
  stop: () => live(active())?.stop(),
  toggleBlocking: () => {
    const tab = active();
    if (blocker && isWebUrl(tab?.url)) { blocker.toggle(tab.url); reload(); push(); }
  },
  find: ({ text, next, forward }) => {
    const wc = live(active());
    if (!wc) return;
    if (text) wc.findInPage(String(text), { findNext: !next, forward: forward !== false });
    else wc.stopFindInPage('clearSelection');
  },
  closeFind: () => { const wc = live(active()); wc?.stopFindInPage('keepSelection'); wc?.focus(); },
};
ipcMain.on('cmd', (e, name, arg) => {
  if (e.sender === ui?.webContents && Object.hasOwn(commands, name)) commands[name](arg);
});
ipcMain.on('sessao', (e) => {
  const p = pre;
  const mine = p && e.sender === p.view.webContents && e.senderFrame === e.sender.mainFrame && originOf(e.senderFrame?.url) === originOf(p.url);
  e.returnValue = mine ? p.store : null;
  if (mine) p.store = null;
});
const queries = {
  suggest: (text) => {
    text = String(text).slice(0, 500);
    const app = named(text);
    const best = app ? null : hist.complete(text) || popular(text);
    preconnect(app ? app.url : best ? best.origin : toUrl(text));
    const size = text.trim().length;
    const sure = best && (best.visits >= 5 || size >= 2);
    prerender(sure ? best.origin + '/' : '');
    const t = text.trim();
    if (!t) return { best, app, items: [] };
    const items = hist.match(text).filter((it) => it.url !== app?.url).slice(0, 4);
    return { best, items: [...(app ? [{ ...app, kind: 'app' }] : []), ...items, { kind: 'search', title: t, url: '' }] };
  },
  top: () => {
    if (!prefs.showSites) return [];
    const shown = (it) => !prefs.hiddenSites.includes(it.url);
    const seen = hist.top().map((it) => ({ ...it, title: siteLabel(it.title) }));
    const extra = STARTERS.filter(([, url]) => !seen.some((it) => it.url === url)).map(([title, url]) => ({ title, url, icon: '' }));
    return [...seen, ...extra].filter(shown).slice(0, 8);
  },
  history: (text) => hist.list(String(text)),
  clearHistory: async () => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', message: 'Apagar todo o histórico?', detail: 'Isso não pode ser desfeito. Logins e abas abertas continuam.',
      buttons: ['Cancelar', 'Apagar'], defaultId: 0, cancelId: 0,
    });
    if (response === 1) hist.clear();
  },
};
ipcMain.handle('query', (e, name, arg) => (e.sender === ui?.webContents && Object.hasOwn(queries, name) ? queries[name](arg) : null));

// ---------- permissões ----------
const AUTO_ALLOW = new Set(['persistent-storage', 'fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const ASK = { media: 'usar a câmera ou o microfone', geolocation: 'saber sua localização', notifications: 'enviar notificações' };
const decisions = new Map(); // valem até fechar o navegador
const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };

function setupPermissions(ses) {
  ses.setPermissionCheckHandler((_wc, perm, origin) =>
    AUTO_ALLOW.has(perm) || decisions.get(`${originOf(origin)} ${perm}`) === true);
  ses.setPermissionRequestHandler(async (wc, perm, cb, details) => {
    if (wc && wc === pre?.view.webContents) return cb(false);
    if (AUTO_ALLOW.has(perm)) return cb(true);
    if (!ASK[perm]) return cb(false);
    const origin = originOf(details.securityOrigin || details.requestingUrl);
    const key = `${origin} ${perm}`;
    if (!decisions.has(key)) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', message: `${origin} quer ${ASK[perm]}`, buttons: ['Bloquear', 'Permitir'], defaultId: 0, cancelId: 0,
      });
      decisions.set(key, response === 1);
    }
    const ok = decisions.get(key);
    const tab = tabs.find((t) => live(t) === wc);
    if (ok && tab && perm !== 'notifications') tab.usesDevices = true;
    cb(ok);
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
  if (q?.tab && q.tab.id !== activeId) activate(q.tab.id);
  toUi('login', q ? { host: q.host, proxy: q.proxy, safe: q.safe } : null);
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
  if (wc && wc === pre?.view.webContents) { pre.failed = true; return reply(); }
  const tab = tabs.find((t) => live(t) === wc);
  logins.push({ tab, reply, proxy: info.isProxy, host: `${info.host}${[80, 443].includes(info.port) ? '' : ':' + info.port}`, safe: details.url.startsWith('https:') || /^(localhost|127\.0\.0\.1)$/.test(info.host) });
  wc?.once('destroyed', () => { const i = logins.findIndex((l) => l.reply === reply); if (i >= 0) { logins.splice(i, 1); if (!quitting) showLogin(); } });
  if (logins.length === 1) showLogin();
});

app.on('web-contents-created', (_e, wc) => {
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument || !UA.full || wc.session !== session.fromPartition('persist:web')) return;
    if (wc.getUserAgent() !== uaFor(d.url)) wc.setUserAgent(uaFor(d.url));
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (wc === ui?.webContents || wc === pre?.view.webContents) return { action: 'deny' };
    // Popups de verdade (login com Google etc.) precisam manter a ligação com a página.
    if (disposition === 'new-window' && (isWebUrl(url) || url === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 520, height: 680, autoHideMenuBar: true, webPreferences: WEB_PREFS } };
    }
    if (isWebUrl(url)) {
      createTab({ url, background: disposition === 'background-tab', after: tabs.find((t) => live(t) === wc) });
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
function restoreTabs() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(sessionFile(), 'utf8')); } catch { /* primeira execução */ }
  const list = (saved?.tabs || []).filter((t) => isWebUrl(t.url));
  for (const t of list) createTab({ ...t, background: true, load: false, restored: true }); // só a ativa carrega
  const fromArgs = process.argv.slice(1).filter(isWebUrl);
  if (fromArgs.length) fromArgs.forEach((url) => createTab({ url }));
  else if (list.length) activate((tabs[saved.active] || tabs[0]).id);
  else createTab();
}

app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  const urls = argv.slice(1).filter(isWebUrl);
  if (urls.length) urls.forEach((url) => createTab({ url }));
});

app.whenReady().then(async () => {
  if (!installer.safeToRun()) return app.exit(0);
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
    if (wc && wc === pre?.view.webContents) { pre.failed = true; return e.preventDefault(); }
    downloads.add(item, push);
    // Aba aberta só para o download: não deixa uma página vazia para trás.
    const tab = tabs.find((t) => live(t) === wc);
    if (tab && !wc.getURL() && tabs.length > 1) setImmediate(() => closeTab(tab.id));
  });
  hist = openHistory();
  web.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'page-preload.js') });
  // O DNS do Chromium avisa quais sites aceitam HTTP/3 já na primeira visita.
  if (turbo.on('dns')) applyDns();

  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BaseWindow({ width: Math.min(1280, area.width), height: Math.min(820, area.height), minWidth: 480, minHeight: 320, title: 'Falcon', backgroundColor: nativeTheme.shouldUseDarkColors ? '#131315' : '#f8f7f5', fullscreen: !process.env.NAV_JANELA });
  ui = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'ui/preload.js'), sandbox: true, contextIsolation: true } });
  win.contentView.addChildView(ui);
  ui.webContents.on('will-navigate', (e) => e.preventDefault());
  ui.webContents.on('before-input-event', shortcut);
  if (win.isFullScreen()) { /* já ocupa a tela */ } else if (area.width <= 1400 || area.height <= 860) win.maximize(); // telas pequenas
  win.on('resize', layout);
  win.on('leave-full-screen', () => { if (pageFullscreen) { pageFullscreen = false; layout(); } });
  win.on('close', (e) => {
    const n = downloads.active().length;
    if (n && dialog.showMessageBoxSync(win, { type: 'question', message: n > 1 ? `${n} downloads ainda não terminaram` : 'Um download ainda não terminou', detail: 'Fechar agora cancela.', buttons: ['Continuar baixando', 'Fechar mesmo assim'], defaultId: 0, cancelId: 0 }) === 0) return e.preventDefault();
    quitting = true; writeSession(); dropPre(); if (spare) spare.webContents.close(); });
  win.on('closed', () => app.quit());
  app.on('will-quit', () => hist.close());
  layout();
  const uiReady = ui.webContents.loadFile(path.join(__dirname, 'ui/index.html'));

  const blockerReady = !turbo.on('bloqueio') ? Promise.resolve() : setupBlocker(web, {
    onUpload: (wc) => uploads.set(wc, Date.now()),
    onBlocked: (wc) => {
      const tab = tabs.find((t) => live(t) === wc);
      if (wc === pre?.view.webContents) pre.blocked++;
      if (tab) { tab.blocked++; if (tab.id === activeId) push(); }
    },
  }).then((b) => { blocker = b; push(); }).catch((e) => console.error('Bloqueador indisponível:', e.message));

  // Espera o bloqueador, mas uma rede ruim não pode travar a abertura.
  filterGate = Promise.race([blockerReady, new Promise((r) => setTimeout(r, 4000))]);
  filterGate.then(() => { filterGate = null; });
  await uiReady;
  restoreTabs();
  if (!process.env.NAV_JANELA) installer.offer(win, prefs, setPref);
  warmSpare();
  setInterval(() => tabs.forEach((t) => [...t.back, ...t.fwd].forEach((e) => { if (Date.now() - e.at > 5 * 60000) unload(e); })), 60000);
  setInterval(() => tabs.filter(canFreeze).forEach((t) => setFrozen(live(t), true)), Math.min(15000, FREEZE_AFTER));
  setInterval(() => tabs.filter(canSuspend).forEach(suspend), Math.min(30000, SUSPEND_AFTER));
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (win && !quitting) writeSession(); });
