// Antes e depois das mudanças da 1.7.0. RAIZ=pasta do código, SO=aba,reabrir,fila,video
import http from 'node:http'; import path from 'node:path'; import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(process.env.RAIZ || path.join(import.meta.dirname, '..')), only = (process.env.SO || 'aba,reabrir,fila,video').split(','), N = +process.env.RODADAS || 3; let port = +process.env.PORTA || 51000;
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]; const show = (n, a, u = 'ms') => console.log(n.padEnd(52), 'mediana', Math.round(med(a)), u, '|', a.map((v) => Math.round(v)).join(' '));
const start = async (args, o = {}) => { const b = await launch(process.execPath, () => [root, ...args], { port: port += 100, ...o }); b.port = port; b.ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => b.ui.ev('state.tabs.length>0')); return b; };
const cpuOf = (dir) => fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x)).reduce((a, x) => { try { if (!fs.readFileSync(`/proc/${x}/cmdline`, 'utf8').includes(dir)) return a; const s = fs.readFileSync(`/proc/${x}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); return a + +f[11] + +f[12]; } catch { return a; } }, 0);
// 1. Voltar a uma aba parada (o prazo de 10 min vira 4 s no teste).
if (only.includes('aba')) for (const url of ['https://tecnoblog.net/', 'https://pt.wikipedia.org/wiki/Brasil']) {
  const out = []; for (let i = 0; i < N; i++) { const b = await start([url], { env: { NAV_SUSPEND_MS: '4000', NAV_FREEZE_MS: '2000' } }); await until(() => b.ui.ev('state.tabs[0].title.length>12&&!state.loading'), 30000, 'carregar').catch(() => {}); await sleep(1500); await b.ui.ev(`nav.cmd('newTab')`); await sleep(11000);
    const t = performance.now(); await b.ui.ev(`nav.cmd('activate',state.tabs[0].id)`); await until(async () => { const x = (await b.targets()).find((y) => y.url.startsWith(url)); if (!x) return false; const p = await attach(x); const ok = await p.ev(`document.visibilityState==='visible'&&performance.getEntriesByName('first-contentful-paint').length>0`).catch(() => false); p.close(); return ok; }, 20000, 'voltar'); out.push(performance.now() - t); await b.stop(); clean(b.dir); }
  show('voltar à aba parada: ' + new URL(url).hostname, out);
}
// 2. Fechar a janela e abrir de novo, como pelo menu.
if (only.includes('reabrir')) {
  const out = []; for (let i = 0; i < N + 2; i++) { const b = await start([]); await sleep(4000); await b.ui.ev(`nav.cmd('quit')`).catch(() => {}); await sleep(2500);
    const env = { ...process.env, NAV_JANELA: '1', NAV_USER_DATA: b.dir }; delete env.ELECTRON_RUN_AS_NODE; const t = performance.now(); const p2 = spawn(process.execPath, [`--remote-debugging-port=${b.port + 60}`, root], { env, stdio: 'ignore' });
    let ui; for (;;) { if (performance.now() - t > 15000) break; try { ui ??= await Promise.any([b.port + 60, ...[0, 20, 40, 80, 100, 120].map((d) => b.port + d)].map(async (q) => { const x = (await (await fetch(`http://127.0.0.1:${q}/json`)).json()).find((y) => y.url.startsWith('file:')); if (!x) throw 0; return attach(x); })); if (await ui.ev(`document.visibilityState==='visible'&&typeof state!=='undefined'&&state.tabs.length>0`)) break; } catch { ui = null; } await sleep(4); }
    out.push(performance.now() - t); p2.kill('SIGTERM'); await b.stop(); await sleep(600); clean(b.dir); }
  show('reabrir depois de fechar', out);
}
// 3. Oito links abertos em segundo plano enquanto uma página está sendo usada; páginas pesadas locais.
const heavy = '<title>pesada</title><script>const f=performance.now()+700;while(performance.now()<f);</script>' + '<div style="background:linear-gradient(red,blue);height:40px">x</div>'.repeat(300) + '<script>setTimeout(()=>{const f=performance.now()+500;while(performance.now()<f);},50)</script>';
if (only.includes('fila')) {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/lendo' ? '<title>lendo</title><body style="height:9000px;background:linear-gradient(#fff,#08f)">' + '<p>texto de leitura</p>'.repeat(400) : heavy); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const late = [], all = []; for (let i = 0; i < N; i++) { const b = await start([base + '/lendo']); const p = await attach(await until(async () => (await b.targets()).find((t) => t.url === base + '/lendo'))); await sleep(2500);
    await p.ev(`q=[];l=performance.now();(function f(){const n=performance.now();q.push(n-l);l=n;scrollBy(0,4);requestAnimationFrame(f)})()`); const t = performance.now(); await b.ui.ev(`for(let i=0;i<8;i++)nav.cmd('openTab','${base}/p'+i)`); await until(() => b.ui.ev(`state.tabs.length===9&&state.tabs.filter(t=>t.title==='pesada'&&!t.loading).length===8`), 40000, 'todas'); all.push(performance.now() - t); const f = await p.ev('q'); late.push(100 * f.filter((x) => x > 25).reduce((a, x) => a + x, 0) / f.reduce((a, x) => a + x, 0)); await b.stop(); clean(b.dir); }
  show('8 abas ao fundo: tempo com rolagem engasgada', late, '%'); show('8 abas ao fundo: até todas carregarem', all); srv.close();
}
// 3b. O mesmo com oito sites de verdade.
if (only.includes('sites')) {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>lendo</title><body style="height:90000px;background:linear-gradient(#fff,#08f)">' + '<p>texto de leitura</p>'.repeat(400)); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/lendo`;
  const sites = ['g1.globo.com', 'www.uol.com.br', 'www.terra.com.br', 'www.folha.uol.com.br', 'www.cnnbrasil.com.br', 'ge.globo.com', 'www.tecmundo.com.br', 'www.estadao.com.br']; const late = [], worst = [];
  for (let i = 0; i < N; i++) { const b = await start([base]); const p = await attach(await until(async () => (await b.targets()).find((t) => t.url === base))); await sleep(2500);
    await p.ev(`q=[];l=performance.now();(function f(){const n=performance.now();q.push(n-l);l=n;scrollBy(0,4);requestAnimationFrame(f)})()`); await b.ui.ev(`for(const s of ${JSON.stringify(sites)})nav.cmd('openTab','https://'+s+'/')`); await sleep(9000); const f = await p.ev('q'); late.push(100 * f.filter((x) => x > 25).reduce((a, x) => a + x, 0) / f.reduce((a, x) => a + x, 0)); worst.push(Math.max(...f)); await b.stop(); clean(b.dir); }
  show('8 sites ao fundo: tempo com rolagem engasgada', late, '%'); show('8 sites ao fundo: pior pausa', worst); srv.close();
}
// 4. Página preparada escondida com vídeo: dados baixados antes de ela aparecer.
if (only.includes('video')) console.log('vídeo: ver tools/escondida.mjs');
process.exit(0);
