// Desliga um item por vez e mede alguns sites. Uso: isolar.mjs url... ; CONFIGS="nome=itens;..."
import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const sites = process.argv.slice(2);
const cfg = Object.fromEntries(process.env.CONFIGS.split(';').map((c) => c.split('='))); const names = Object.keys(cfg); const res = {};
const seed = fs.mkdtempSync('/tmp/nav-seed-'); { const b = await launch(process.execPath, () => [root], { port: 9346, dir: seed }); await until(() => fs.readdirSync(seed).some((f) => f.endsWith('.bin')), 20000); await b.stop(); clean(path.join(seed, 'x')); }
for (let i = 0; i < (Number(process.env.RODADAS) || 4); i++) for (let j = 0; j < names.length; j++) { const k = names[(i + j) % names.length];
  const dir = fs.mkdtempSync('/tmp/nav-'); for (const f of fs.readdirSync(seed)) if (f.endsWith('.bin')) fs.copyFileSync(path.join(seed, f), path.join(dir, f));
  const b = await launch(process.execPath, () => [root], { port: 9346, dir, env: { NAV_OFF: cfg[k] } });
  try { const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`)); await sleep(2000); let p;
    for (const url of sites) { const t0 = Date.now(); ui.ev(`nav.cmd('navigate',${JSON.stringify(url)})`); p ??= await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('http'))));
      const r = await until(() => p.ev(`(()=>{const n=performance.getEntriesByType('navigation')[0],f=performance.getEntriesByName('first-contentful-paint')[0],o=performance.timeOrigin-${t0};return o<-5||!n?.loadEventEnd||!f?null:[o+f.startTime,o+n.loadEventEnd,o+n.responseStart]})()`), 12000); ((res[url] ??= {})[k] ??= []).push(r); await sleep(300); }
  } catch (e) { console.log(k, e.message); } await b.stop(); clean(dir); }
clean(seed); const med = (v) => { v.sort((a, b) => a - b); return Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2); };
for (const u of sites) { console.log(u); for (const k of names) if (res[u]?.[k]) console.log('  ' + k.padEnd(16), ['aparece', 'carrega', '1º byte'].map((m, i) => `${m} ${med(res[u][k].map((r) => r[i]))}`).join(' | ')); }
process.exit(0);
