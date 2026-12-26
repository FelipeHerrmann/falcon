// Aba escondida que gasta processador: congela, volta e mantém o estado.
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
let beats = 0; const srv = http.createServer((q, r) => { if (q.url === '/b') { beats++; return r.end(); } r.setHeader('content-type', 'text/html'); r.end(`<title>P${q.url}</title><input id=i><script>n=0;${q.url === '/pesada' ? `setInterval(()=>{const f=performance.now()+20;while(performance.now()<f);n++},50);setInterval(()=>fetch('/b'),200)` : ''}</script>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
for (const off of ['congelar', '']) {
  const b = await launch(process.execPath, () => [root, base + '/pesada'], { port: 27000, env: { NAV_FREEZE_MS: '2000', NAV_OFF: off } });
  const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); const p = await attach(await until(async () => (await b.targets()).find((t) => t.url === base + '/pesada'))); await until(() => p.ev(`!!document.getElementById('i')`), 8000, 'página'); await p.ev(`document.getElementById('i').value='texto'`);
  const pid = fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x)).filter((x) => { try { return fs.readFileSync(`/proc/${x}/cmdline`, 'utf8').includes('--type=renderer') && fs.readFileSync(`/proc/${x}/cmdline`, 'utf8').includes(b.dir); } catch { return false; } });
  const ticks = () => pid.reduce((a, x) => { try { const s = fs.readFileSync(`/proc/${x}/stat`, 'utf8'); const f = s.slice(s.lastIndexOf(')') + 2).split(' '); return a + +f[11] + +f[12]; } catch { return a; } }, 0);
  p.close(); await ui.ev(`document.getElementById('new').click()`); await sleep(6000); const h = beats, c = ticks(); await sleep(4000); const cpu = ((ticks() - c) / 4).toFixed(1), hits = beats - h;
  console.log(off ? 'sem congelar:' : 'congelada:  ', 'CPU da aba escondida', cpu + '%', '| pedidos em 4 s:', hits);
  if (!off) { check('parou de gastar', cpu < 3 && hits === 0); await ui.ev(`document.querySelectorAll('.tab')[0].click()`); await sleep(1500); const q = await attach((await b.targets()).find((t) => t.url === base + '/pesada')); const n = await q.ev('n'); await sleep(600); check('volta a funcionar', await q.ev('n') > n && beats > h + hits); check('estado mantido', (await q.ev(`document.getElementById('i').value`)) === 'texto'); }
  await b.stop(); clean(b.dir);
}
srv.close(); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
