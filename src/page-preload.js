'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const off = (process.argv.find((a) => a.startsWith('--nav-off=')) || '').slice(10).split(',');

// Página pré-aberta do mesmo site: recebe o sessionStorage da aba antes de qualquer script do site.
if (process.isMainFrame && location.protocol === 'https:') {
  try {
    if (!sessionStorage.length) for (const [k, v] of JSON.parse(ipcRenderer.sendSync('sessao') || '[]')) sessionStorage.setItem(k, v);
  } catch { /* armazenamento bloqueado */ }
}

// YouTube em H.264 por padrão, que placas antigas aceleram. NAV_VIDEO=av1 prefere AV1.
const h264 = process.argv.includes('--nav-video=h264');
if (!off.includes('av1') && /(^|\.)(youtube|youtube-nocookie)\.com$/.test(location.hostname)) {
  contextBridge.executeInMainWorld({ args: [h264], func: (h264) => {
    try { localStorage.setItem('yt-player-av1-pref', h264 ? '-1' : '8192'); } catch { /* armazenamento bloqueado */ }
    if (!h264 || !window.MediaSource) return;
    const original = MediaSource.isTypeSupported.bind(MediaSource);
    MediaSource.isTypeSupported = (type) => !/av01|vp0?9/i.test(type) && original(type);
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
}

// Ao parar o mouse num link do mesmo site, busca a página antes do clique.
// Links com parâmetros ou que parecem executar ações ficam de fora.
if (!off.includes('prebusca') && process.isMainFrame && /^https?:$/.test(location.protocol)) {
  addEventListener('DOMContentLoaded', () => {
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
