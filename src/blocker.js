'use strict';
const { app, webContents } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { on } = require('./turbo');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');

const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const NO_ADS = ['wikipedia.org', 'wikimedia.org', 'github.com', 'githubassets.com'];
const adFree = (host) => on('semfiltro') && NO_ADS.some((h) => host === h || host.endsWith('.' + h));
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

async function setupBlocker(ses, { onBlocked, onUpload }) {
  const dir = app.getPath('userData');
  const cache = path.join(dir, `filtros-${require('@ghostery/adblocker/package.json').version}.bin`);
  const offFile = path.join(dir, 'sites-sem-bloqueio.json');
  let off = new Set();
  try { off = new Set(JSON.parse(await fs.readFile(offFile, 'utf8'))); } catch { /* nenhum ainda */ }
  const isOn = (url) => !off.has(hostOf(url));

  const download = async () => {
    const b = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    await fs.writeFile(cache + '.tmp', b.serialize());
    await fs.rename(cache + '.tmp', cache);
    return b;
  };

  // Respeita os sites em que o usuário desligou o bloqueio.
  const enable = (b) => {
    const { onBeforeRequest, onHeadersReceived, onInjectCosmeticFilters } = b;
    const wcOf = (d) => d.webContents || (d.webContentsId ? webContents.fromId(d.webContentsId) : null);
    b.onBeforeRequest = (d, cb) => {
      const wc = wcOf(d);
      if (wc && d.uploadData?.some((x) => x.file || x.blobUUID || x.bytes?.length > 200000)) onUpload(wc);
      if (wc && !isOn(wc.getURL())) return cb({});
      onBeforeRequest(d, (r) => { if (wc && (r.cancel || r.redirectURL)) onBlocked(wc); cb(r); });
    };
    b.onHeadersReceived = (d, cb) => {
      const page = d.resourceType === 'mainFrame' ? d.url : wcOf(d)?.getURL();
      return isOn(page) ? onHeadersReceived(d, cb) : cb({});
    };
    b.onInjectCosmeticFilters = async (e, url, msg) =>
      isOn(e.sender.getURL()) && !adFree(hostOf(e.sender.getURL())) ? onInjectCosmeticFilters(e, url, msg) : undefined;
    // Cada script do bloqueador roda no próprio escopo. Soltos, as funções de mesmo nome se sobrescrevem
    // e entram em laço infinito: era o que impedia o player do YouTube de aparecer.
    const cosmetics = b.getCosmeticsFilters.bind(b);
    b.getCosmeticsFilters = (o) => {
      const r = cosmetics(o);
      return { ...r, scripts: r.scripts.map((code) => `(() => {${code}\n})();`) };
    };
    b.enableBlockingInSession(ses);
    // Sites sem anúncios: os pedidos nem passam pelo filtro.
    if (on('semfiltro')) {
      ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'], excludeUrls: NO_ADS.map((h) => `https://*.${h}/*`) }, (d, cb) => b.onBeforeRequest(d, cb));
    }
    // Só páginas e frames recebem regras de cabeçalho; os outros pedidos pulam essa etapa.
    if (on('filtrohtml')) {
      ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] }, (d, cb) => b.onHeadersReceived(d, cb));
    }
    if (!on('observador')) b.config.enableMutationObserver = false;
  };

  let engine;
  try { engine = ElectronBlocker.deserialize(new Uint8Array(await fs.readFile(cache))); } catch { /* baixa abaixo */ }
  if (engine) {
    const { mtimeMs } = await fs.stat(cache);
    if (Date.now() - mtimeMs > MAX_AGE) {
      setTimeout(() => download().catch(() => {}), 30000); // passa a valer na próxima abertura
    }
  } else {
    engine = await download();
  }
  enable(engine);

  return {
    isOn,
    toggle(url) {
      const host = hostOf(url);
      if (!off.delete(host)) off.add(host);
      fs.writeFile(offFile, JSON.stringify([...off]), { mode: 0o600 }).catch(() => {});
    },
  };
}
module.exports = { setupBlocker };
