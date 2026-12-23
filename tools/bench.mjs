// Compara com o Chrome: perfis limpos, ordem alternada, um navegador por vez.
import fs from 'node:fs'; import path from 'node:path';
import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..');
const sites = process.argv.slice(2).length ? process.argv.slice(2) : ['https://g1.globo.com/', 'https://www.uol.com.br/', 'https://pt.wikipedia.org/wiki/Brasil'];
const ROUNDS = Number(process.env.RODADAS) || 3; // RODADAS=1 para uma olhada rápida
const seed = fs.mkdtempSync('/tmp/nav-seed-');
function pss(dir) { // memória de todos os processos do navegador
  let kb = 0; const all = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)); const kids = new Map();
  for (const p of all) try { const s = fs.readFileSync(`/proc/${p}/stat`, 'utf8'); const pp = s.slice(s.lastIndexOf(')') + 2).split(' ')[1]; kids.set(pp, [...(kids.get(pp) || []), p]); } catch {}
  const walk = (p) => { try { kb += Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))[1]); } catch {} (kids.get(p) || []).forEach(walk); };
  walk(String(dir)); return kb / 1024;
}
async function run(kind) {
  const nosso = kind === 'nosso'; let dir;
  if (nosso) { dir = fs.mkdtempSync('/tmp/nav-'); fs.cpSync(seed, dir, { recursive: true }); }
  const b = nosso ? await launch(process.execPath, () => [root], { port: 9334, dir })
    : await launch('google-chrome', (d) => [`--user-data-dir=${d}`, '--no-first-run', '--no-default-browser-check', '--window-size=1280,820', 'about:blank'], { port: 9335 });
  const out = [];
  try {
    let p, ui;
    if (nosso) {
      ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:'))));
      await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`));
      await ui.ev(`nav.cmd('navigate','http://127.0.0.1:9/')`); await sleep(500); // cria a aba
      p = await attach(await until(async () => (await b.targets()).find((t) => t.type !== 'browser' && !t.url.startsWith('file:') && t.webSocketDebuggerUrl)));
    } else p = await attach(await until(async () => (await b.targets()).find((t) => t.type === 'page' && t.url === 'about:blank')));
    let reqs = 0, bytes = 0, loaded = null, main;
    p.on((m) => { if (m.method === 'Network.responseReceived') reqs++; if (m.method === 'Network.loadingFinished') bytes += m.params.encodedDataLength; if (m.method === 'Page.loadEventFired') loaded?.(); });
    await p.send('Network.enable'); await p.send('Page.enable'); await p.send('Performance.enable');
    await sleep(2000);
    for (const url of sites) {
      reqs = bytes = 0; const cpu = async () => Object.fromEntries((await p.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const done = new Promise((r) => { loaded = () => r(true); }); const t0 = performance.now();
      if (nosso) await ui.ev(`nav.cmd('navigate',${JSON.stringify(url)})`); else await p.send('Page.navigate', { url });
      const ok = await Promise.race([done, sleep(20000)]); const load = ok ? (performance.now() - t0) / 1000 : null; loaded = null;
      await sleep(2000);
      const fcp = await p.ev(`(performance.getEntriesByName('first-contentful-paint')[0]||{}).startTime`).catch(() => null);
      out.push({ url, load, fcp: fcp ? fcp / 1000 : null, reqs, mb: bytes / 1e6, script: (await cpu()).ScriptDuration, ram: pss(b.proc.pid) });
    }
  } finally { await b.stop(); await sleep(300); clean(b.dir); }
  return out;
}
// Baixa os filtros uma vez, para medir o uso normal e não a primeira abertura.
{ const b = await launch(process.execPath, () => [root], { port: 9334, dir: seed }); await until(() => fs.readdirSync(seed).some((f) => f.endsWith('.bin')), 20000, 'filtros'); await b.stop(); }
const all = { chrome: [], nosso: [] };
for (let i = 0; i < ROUNDS; i++) for (const k of i % 2 ? ['nosso', 'chrome'] : ['chrome', 'nosso']) {
  try { all[k].push(await run(k)); } catch (e) { console.log('rodada falhou', k, e.message); }
}
clean(seed);
const f = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? `${v[v.length >> 1].toFixed(1)} (${v[0].toFixed(1)}-${v.at(-1).toFixed(1)}, n=${v.length})` : '-'; };
for (const [i, url] of sites.entries()) { console.log('\n' + url); for (const k of ['chrome', 'nosso']) { const r = all[k].map((x) => x[i]); console.log(k.padEnd(7), Object.keys(r[0] || {}).slice(1).map((m) => `${m} ${f(r.map((x) => x[m]))}`).join(' | ')); } }
