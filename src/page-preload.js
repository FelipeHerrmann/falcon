'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const off = (process.argv.find((a) => a.startsWith('--nav-off=')) || '').slice(10).split(',');

// Página pré-aberta do mesmo site: recebe o sessionStorage da aba antes de qualquer script do site.
if (process.isMainFrame && location.protocol === 'https:') {
  try {
    if (!sessionStorage.length) for (const [k, v] of JSON.parse(ipcRenderer.sendSync('sessao') || '[]')) sessionStorage.setItem(k, v);
  } catch { /* armazenamento bloqueado */ }
}

// YouTube no formato que a placa deste computador acelera (main.js escolhe). NAV_VIDEO força h264, vp9 ou av1.
const codec = (process.argv.find((a) => a.startsWith('--nav-video=')) || '').slice(12);
if (!off.includes('av1') && /(^|\.)(youtube|youtube-nocookie)\.com$/.test(location.hostname)) {
  contextBridge.executeInMainWorld({ args: [codec], func: (codec) => {
    try { localStorage.setItem('yt-player-av1-pref', codec === 'av1' ? '8192' : '-1'); } catch { /* armazenamento bloqueado */ }
    if (codec === 'av1' || !window.MediaSource) return;
    const original = MediaSource.isTypeSupported.bind(MediaSource);
    MediaSource.isTypeSupported = (type) => !(codec === 'vp9' ? /av01/i : /av01|vp0?9/i).test(type) && original(type);
  } });
}

// Prevê em qual link o mouse vai parar e avisa antes de ele chegar. Quem decide se pode abrir é o main.js.
if (!off.includes('mira') && process.isMainFrame && location.protocol === 'https:') {
  let trail = [], last = 0, guess = '', sent = '';
  addEventListener('mousemove', (e) => {
    const now = e.timeStamp;
    if (!e.isTrusted || e.buttons || now - last < 24) return;
    last = now;
    trail = trail.filter((p) => now - p.t < 90);
    trail.push({ x: e.clientX, y: e.clientY, t: now });
    const a = trail[0], dt = now - a.t;
    if (dt < 40) return;
    const m = trail[trail.length >> 1];
    const v1 = Math.hypot(m.x - a.x, m.y - a.y) / Math.max(1, m.t - a.t), v2 = Math.hypot(e.clientX - m.x, e.clientY - m.y) / Math.max(1, now - m.t);
    // Só vale quando o mouse está freando: é sinal de que o alvo está perto.
    if (v2 >= v1 * 0.95 || v2 < 0.05) { guess = ''; return; }
    // Distância que falta até parar, mantendo esta freada (v²/2a), com teto de 90 ms de movimento.
    const left = Math.min(v2 * 90, (v2 * v2 * dt) / (4 * (v1 - v2))) / (Math.hypot(e.clientX - m.x, e.clientY - m.y) || 1);
    const link = document.elementFromPoint(e.clientX + (e.clientX - m.x) * left, e.clientY + (e.clientY - m.y) * left)?.closest?.('a[href]');
    const href = typeof link?.href === 'string' ? link.href : '';
    if (href && href === guess && href !== sent) { sent = href; ipcRenderer.send('mira', href); }
    guess = href;
  }, { passive: true, capture: true });
  // Apertou num link: já começa, sem esperar soltar o botão.
  addEventListener('pointerdown', (e) => {
    const link = e.isTrusted && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.target.closest?.('a[href]');
    if (link && typeof link.href === 'string' && link.href !== sent) { sent = link.href; ipcRenderer.send('mira', sent); }
  }, { passive: true, capture: true });
}

// Quanto a consulta de DNS demorou para abrir esta página. Só o tempo: o main.js usa para perceber um DNS que trava.
if (process.isMainFrame && location.protocol === 'https:') addEventListener('load', () => setTimeout(() => {
  const n = performance.getEntriesByType('navigation')[0], ms = n ? Math.round(n.domainLookupEnd - n.domainLookupStart) : 0;
  if (ms > 0) ipcRenderer.send('dns', ms);
}, 0));

// Conta quais links estão em destaque na tela. O main.js decide quais podem ser abertos antes do clique.
if (!off.includes('pagina') && process.isMainFrame && location.protocol === 'https:') {
  let timer = 0, sent = '';
  const look = () => {
    if (document.visibilityState !== 'visible') return;
    const best = new Map(), links = document.links;
    for (let i = 0; i < links.length && i < 1500; i++) {
      const a = links[i], r = a.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (w < 40 || h < 12 || typeof a.href !== 'string' || !a.href.startsWith('https:')) continue;
      const score = Math.min(w * h, 150000) * (a.querySelector('h1,h2,h3') || a.closest('h1,h2,h3') ? 3 : 1) * (a.closest('nav,footer,aside') ? 0.3 : 1);
      if (score > (best.get(a.href) || 0)) best.set(a.href, score);
    }
    const urls = [...best].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([u]) => u);
    if (urls.length && urls.join() !== sent) { sent = urls.join(); ipcRenderer.send('provaveis', urls); }
  };
  const soon = (ms) => { clearTimeout(timer); timer = setTimeout(() => requestIdleCallback(look, { timeout: 1500 }), ms); };
  if (document.readyState === 'complete') soon(1000); else addEventListener('load', () => soon(1000)); // antes disso, atrasa quem troca de site logo em seguida
  let told = 0;
  addEventListener('scroll', () => { soon(500); const now = Date.now(); if (now - told > 300) { told = now; ipcRenderer.send('rolando'); } }, { passive: true });
  ipcRenderer.on('olhar', () => { sent = ''; soon(500); });
}

// Ao parar o mouse num link do mesmo site, busca a página antes do clique.
// Links com parâmetros ou que parecem executar ações ficam de fora.
if (!off.includes('prebusca') && process.isMainFrame && /^https?:$/.test(location.protocol)) {
  addEventListener('DOMContentLoaded', async () => {
    if (!await ipcRenderer.invoke('prebusca').catch(() => false)) return; // desligado nas configurações
    if (!document.head || document.querySelector('script[type=speculationrules]')) return;
    const risky = ['log-?out', 'sign-?out', 'log-?off', 'sair', 'delete', 'remove', 'excluir', 'cart', 'carrinho', 'checkout', 'download', 'unsubscribe', 'api'];
    // Em lojas, quase todo link de produto tem parâmetros.
    const shop = /(^|\.)(amazon\.com(\.br)?|mercadolivre\.com\.br|magazineluiza\.com\.br|kabum\.com\.br|shopee\.com\.br|olx\.com\.br)$/.test(location.hostname);
    const s = document.createElement('script');
    s.type = 'speculationrules';
    try { s.textContent = JSON.stringify({ prefetch: [{ eagerness: 'moderate', where: { and: [
      { href_matches: '/*' },
      { not: { href_matches: risky.map((w) => `/*${w.replace('-?', '')}*`).concat(risky.filter((w) => w.includes('-?')).map((w) => `/*${w.replace('-?', '-')}*`)) } },
      { not: { selector_matches: `${shop ? '' : 'a[href*="?"],'}a[rel~=nofollow],a[download],a[onclick]` } },
    ] } }] }); } catch { return; } // sites com Trusted Types não aceitam
    document.head.append(s);
  });
}
