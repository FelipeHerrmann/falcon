'use strict';
const { app, webContents } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { on } = require('./turbo');

const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const RETRY = Number(process.env.NAV_FILTROS_MS) || 10000; // a variável é só para testes
const BUILTIN = path.join(__dirname, 'filtros.bin'); // vem no programa (tools/filtros.mjs), para a primeira abertura já bloquear
const NO_ADS = ['wikipedia.org', 'wikimedia.org', 'github.com', 'githubassets.com'];
const adFree = (host) => on('semfiltro') && NO_ADS.some((h) => host === h || host.endsWith('.' + h));
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

async function setupBlocker(ses, { onBlocked, onUpload }) {
  const { ElectronBlocker } = require('@ghostery/adblocker-electron'); // pesado: só depois de a janela aparecer
  const dir = app.getPath('userData');
  const cache = path.join(dir, `filtros-${require('@ghostery/adblocker/package.json').version}.bin`);
  // O bloqueio vale sempre, em todos os sites. Até a 1.9 dava para desligar por site: essa lista não vale mais.
  fs.rm(path.join(dir, 'sites-sem-bloqueio.json'), { force: true }).catch(() => {});

  const download = async () => {
    const b = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    await fs.writeFile(cache + '.tmp', b.serialize());
    await fs.rename(cache + '.tmp', cache);
    return b;
  };

  const enable = (b) => {
    const { onBeforeRequest, onHeadersReceived, onInjectCosmeticFilters } = b;
    const wcOf = (d) => d.webContents || (d.webContentsId ? webContents.fromId(d.webContentsId) : null);
    b.onBeforeRequest = (d, cb) => {
      const wc = wcOf(d);
      if (wc && d.uploadData?.some((x) => x.file || x.blobUUID || x.bytes?.length > 200000)) onUpload(wc);
      onBeforeRequest(d, (r) => { if (wc && (r.cancel || r.redirectURL)) onBlocked(wc); cb(r); });
    };
    b.onHeadersReceived = (d, cb) => onHeadersReceived(d, cb);
    b.onInjectCosmeticFilters = async (e, url, msg) => (!adFree(hostOf(e.sender.getURL())) ? onInjectCosmeticFilters(e, url, msg) : undefined);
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

  // Troca os filtros sem reiniciar: com a prontidão, o Falcon pode ficar aberto por semanas.
  let current = null;
  const use = (b) => { if (current) current.disableBlockingInSession(ses); enable(b); current = b; };
  let engine;
  try { engine = ElectronBlocker.deserialize(new Uint8Array(await fs.readFile(cache))); } catch { /* baixa abaixo */ }
  if (!engine && on('embutidos')) try { engine = ElectronBlocker.deserialize(new Uint8Array(await fs.readFile(BUILTIN))); } catch { /* rodando do código, sem gerar o arquivo */ }
  // Sem filtros guardados e sem internet: tenta de novo até conseguir.
  for (let wait = RETRY; !engine; wait = Math.min(wait * 2, 30 * 60000)) {
    try { engine = await download(); } catch (e) { console.error('Filtros do bloqueador:', e.message); await new Promise((r) => setTimeout(r, wait)); }
  }
  use(engine);
  let busy = false;
  const refresh = async () => {
    if (busy) return;
    busy = true;
    try {
      const at = await fs.stat(cache).then((x) => x.mtimeMs, () => 0); // só tem os embutidos: baixa os de hoje
      if (Date.now() - at > MAX_AGE) use(await download());
    } catch { /* na próxima vez */ } finally { busy = false; }
  };
  setTimeout(refresh, Math.min(30000, RETRY * 3));
  setInterval(refresh, 6 * 3600000);

  return current;
}
// Enquanto os filtros não ficam prontos: a página é pedida na hora, e só a resposta e o que ela carrega esperam.
// Assim nada passa sem filtro. `ready` entrega o bloqueador, ou nada se ele demorar demais.
function holdUntil(ses, ready) {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (d.resourceType === 'mainFrame') return cb({});
    ready.then((b) => (b ? b.onBeforeRequest(d, cb) : cb({})));
  });
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] }, (d, cb) => { ready.then((b) => (b ? b.onHeadersReceived(d, cb) : cb({}))); });
}
module.exports = { setupBlocker, holdUntil };
