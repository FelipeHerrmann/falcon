// Comparação justa com o Chrome: mesma medição nos dois, sem pré-abrir nem pré-conectar.
import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const ROUNDS = Number(process.env.RODADAS) || 3;
const sites = process.argv.length > 2 ? process.argv.slice(2) : ['https://www.google.com/search?q=receita+de+bolo', 'https://www.youtube.com/', 'https://g1.globo.com/', 'https://www.uol.com.br/', 'https://www.terra.com.br/', 'https://www.folha.uol.com.br/', 'https://www.mercadolivre.com.br/', 'https://www.amazon.com.br/', 'https://pt.wikipedia.org/wiki/Brasil', 'https://github.com/electron/electron'];
const seed = fs.mkdtempSync('/tmp/nav-seed-'); { const b = await launch(process.execPath, () => [root], { port: 9344, dir: seed }); await until(() => fs.readdirSync(seed).some((f) => f.endsWith('.bin')), 20000); await b.stop(); }
async function run(k) {
  const dir = fs.mkdtempSync('/tmp/nav-'); if (k === 'nosso') { fs.cpSync(seed, dir, { recursive: true }); try { fs.unlinkSync(path.join(dir, 'Partitions/web/Cache')); fs.unlinkSync(path.join(dir, 'Partitions/web/Code Cache')); } catch {} }
  const start = 'data:text/html,<title>inicio</title>inicio'; const s0 = Date.now();
  const b = k === 'nosso' ? await launch(process.execPath, () => [root], { port: 9344, dir }) : await launch('google-chrome', (d) => [`--user-data-dir=${d}`, '--no-first-run', '--no-default-browser-check', '--start-maximized', start], { port: 9345, dir });
  const out = {};
  try {
    let p, ui;
    if (k === 'nosso') { ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`)); out.abrir = Date.now() - s0; await sleep(2500); }
    else { p = await attach(await until(async () => (await b.targets()).find((t) => t.type === 'page' && t.url.startsWith('data:')))); await until(() => p.ev(`document.readyState==='complete'`)); out.abrir = Date.now() - s0; await sleep(2500); }
    for (const url of sites) {
      const t0 = Date.now(); if (ui) ui.ev(`nav.cmd('navigate',${JSON.stringify(url)})`); else p.send('Page.navigate', { url }).catch(() => {});
      
      const q = `(()=>{const n=performance.getEntriesByType('navigation')[0],f=performance.getEntriesByName('first-contentful-paint')[0],o=performance.timeOrigin-${t0};if(o<-5||!n||!n.loadEventEnd||!f)return null;return{host:location.hostname,aparece:o+f.startTime,pronto:o+n.domContentLoadedEventEnd,carrega:o+n.loadEventEnd}})()`;
      // No Falcon a página pode trocar de processo: conecta de novo na que está à mostra, nunca num quadro dentro dela.
      const look = async () => { if (!ui) return p.ev(q); const at = await ui.ev('state.url'), t = (await b.targets()).find((x) => x.type === 'page' && x.url === at && at.startsWith('http')); if (!t) return null; if (t.id !== p?.id) p = Object.assign(await attach(t), { id: t.id }); return p.ev(q); };
      try { out[url] = await until(look, 12000); } catch { out[url] = null; }
      await sleep(400);
    }
  } finally { await b.stop(); clean(dir); }
  return out;
}
const all = { chrome: [], nosso: [] };
for (let i = 0; i < ROUNDS; i++) for (const k of i % 2 ? ['nosso', 'chrome'] : ['chrome', 'nosso']) try { const r = await run(k); all[k].push(r); console.log(i + 1, k, 'abrir', r.abrir, sites.map((u) => r[u] ? Math.round(r[u].carrega) : '-').join(' ')); } catch (e) { console.log(k, 'falhou', e.message); }
clean(seed);
const med = (v) => { v = v.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : NaN; };
console.log('abrir o navegador (ms): chrome', med(all.chrome.map((r) => r.abrir)), 'nosso', med(all.nosso.map((r) => r.abrir)));
const ratio = { aparece: [], pronto: [], carrega: [] };
for (const u of sites) { const c = (k, m) => med(all[k].map((r) => r[u]?.[m])); const n = (k) => all[k].filter((r) => r[u]).length;
  console.log(new URL(u).hostname.padEnd(26), Object.keys(ratio).map((m) => { const a = c('chrome', m), b = c('nosso', m); if (a && b) ratio[m].push(a / b); return `${m} ${Math.round(a)}→${Math.round(b)}`; }).join(' | '), `n=${n('chrome')}/${n('nosso')}`); }
for (const m in ratio) console.log(m, 'média geométrica: nosso é', Math.exp(ratio[m].reduce((a, x) => a + Math.log(x), 0) / ratio[m].length).toFixed(2) + 'x', `| ganha em ${ratio[m].filter((x) => x > 1.05).length}, empata em ${ratio[m].filter((x) => x <= 1.05 && x >= 0.95).length}, perde em ${ratio[m].filter((x) => x < 0.95).length}`);
process.exit(0);
