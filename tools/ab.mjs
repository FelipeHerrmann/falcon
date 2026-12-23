// Liga e desliga otimizações. Mede do comando até a página carregar, na 1ª visita e após reabrir com o disco frio.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const url = process.argv[2] || 'https://www.uol.com.br/'; const ROUNDS = Number(process.env.RODADAS) || 3;
const configs = { tudo: '', 'sem cache RAM': 'cache', nada: 'cache,aquecer,dns,preconexao' };
const seed = fs.mkdtempSync('/tmp/nav-seed-'); const b0 = await launch(process.execPath, () => [root], { port: 9337, dir: seed });
await until(() => fs.readdirSync(seed).some((f) => f.endsWith('.bin')), 20000, 'filtros'); await b0.stop();
const evict = (d) => execFileSync('python3', ['-I', '-c', `import os,sys
for r,_,fs in os.walk(sys.argv[1]):
  for f in fs:
    p=os.path.join(r,f)
    if os.path.isfile(p):
      h=os.open(p,os.O_RDONLY);os.fsync(h);os.posix_fadvise(h,0,0,os.POSIX_FADV_DONTNEED);os.close(h)`, d]);
async function visit(dir, off) {
  const b = await launch(process.execPath, () => [root], { port: 9337, dir, env: { NAV_OFF: off } });
  try {
    const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`)); await sleep(2300);
    await ui.ev(`nav.cmd('typing',${JSON.stringify(url)})`); await sleep(500);
    const t0 = await ui.ev(`(nav.cmd('navigate',${JSON.stringify(url)}),Date.now())`);
    const host = new URL(url).hostname; const p = await attach(await until(async () => (await b.targets()).find((t) => t.url.includes(host))));
    return await until(() => p.ev(`(()=>{const n=performance.getEntriesByType('navigation')[0],f=performance.getEntriesByName('first-contentful-paint')[0];if(!n.loadEventEnd||!f)return null;const o=performance.timeOrigin-${t0};return{fcp:o+f.startTime,load:o+n.loadEventEnd,reqs:performance.getEntriesByType('resource').length}})()`), 20000, 'página');
  } finally { await sleep(300); await b.stop(); }
}
const res = Object.fromEntries(Object.keys(configs).map((k) => [k, []])); const names = Object.keys(configs);
for (let i = 0; i < ROUNDS; i++) for (let j = 0; j < names.length; j++) { const k = names[(i + j) % names.length]; const dir = fs.mkdtempSync('/tmp/nav-'); fs.cpSync(seed, dir, { recursive: true });
  try { const a = await visit(dir, configs[k]); fs.rmSync(path.join(dir, 'abas.json'), { force: true }); evict(dir); res[k].push([a, await visit(dir, configs[k])]); } catch (e) { console.log(k, 'falhou', e.message); }
  clean(dir); }
clean(seed);
const med = (v) => { v.sort((a, b) => a - b); return `${Math.round(v[v.length >> 1])} (${Math.round(v[0])}-${Math.round(v.at(-1))})`; };
for (const k of names) for (const [n, i] of [['1ª visita', 0], ['reaberto ', 1]]) if (res[k].length) console.log(k.padEnd(14), n, ['fcp', 'load', 'reqs'].map((m) => `${m} ${med(res[k].map((r) => r[i][m]))}`).join(' | '));
process.exit(0);
