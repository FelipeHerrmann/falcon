// Vale a pena pré-abrir os links mais prováveis? Clique rápido (60 ms de mouse) no link em maior destaque, RAM e dados.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..');
const sites = (process.env.SITES || 'https://g1.globo.com/,https://www.uol.com.br/,https://www.folha.uol.com.br/,https://www.terra.com.br/,https://tecnoblog.net/,https://pt.wikipedia.org/wiki/Brasil').split(',');
const rx = () => fs.readdirSync('/sys/class/net').filter((n) => n !== 'lo').reduce((s, n) => s + Number(fs.readFileSync(`/sys/class/net/${n}/statistics/rx_bytes`, 'utf8')), 0) / 1e6;
const b = await launch(process.execPath, () => [root], { port: Number(process.env.PORTA) || 27000 });
const tree = () => { const kids = {}; for (const l of execFileSync('ps', ['-eo', 'pid=,ppid=']).toString().trim().split('\n')) { const [p, q] = l.trim().split(/\s+/); (kids[q] ||= []).push(p); } const all = []; const go = (p) => { all.push(p); (kids[p] || []).forEach(go); }; go(String(b.proc.pid)); return all; };
const ram = () => Math.round(tree().reduce((s, p) => { try { return s + Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))[1]); } catch { return s; } }, 0) / 1024);
const cpu = () => tree().reduce((s, p) => { try { const f = fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' '); return s + Number(f[11]) + Number(f[12]); } catch { return s; } }, 0) / 100;
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await sleep(2500);
const list = async () => (await b.targets()).filter((t) => t.type === 'page' && t.url.startsWith('http'));
let instant = 0;
for (const site of sites) {
  const host = new URL(site).hostname;
  try {
    const old = new Set((await list()).map((t) => t.id)), rx0 = rx(), c0 = cpu();
    await ui.ev(`nav.cmd('navigate',${JSON.stringify(site)})`); await until(() => ui.ev(`state.url.includes(${JSON.stringify(host.replace(/^www\./, ''))})&&!state.loading`), 20000, 'carregar'); await sleep(9000);
    const src = (await list()).find((t) => t.url === undefined) || (await until(async () => { const u = await ui.ev('state.url'); return (await list()).find((t) => t.url === u); })); const p = await attach(src);
    const cost = { ram: ram(), mb: rx() - rx0, cpu: cpu() - c0 }, n = (await list()).length - 1;
    const q = await p.ev(`(()=>{const best=[];for(const a of document.links){const r=a.getBoundingClientRect();const w=Math.min(r.right,innerWidth)-Math.max(r.left,0),h=Math.min(r.bottom,innerHeight)-Math.max(r.top,0);if(w<40||h<12||!a.href.startsWith('https:'))continue;const u=new URL(a.href);if(u.pathname.length<${host.includes('wikipedia') ? 8 : 25}||/login|assine|Especial:|Ficheiro:/i.test(u.href)||u.search&&u.origin!==location.origin)continue;
      const x=Math.max(r.left,0)+w/2,y=Math.max(r.top,0)+h/2,e=document.elementFromPoint(x,y);if(!e||e.closest('a')!==a)continue;best.push({x,y,href:a.href,s:Math.min(w*h,150000)*(a.querySelector('h1,h2,h3')||a.closest('h1,h2,h3')?3:1)*(a.closest('nav,footer,aside')?.3:1)})}return best.sort((a,b)=>b.s-a.s)[0]||null})()`);
    if (!q) { console.log(host.padEnd(24), 'sem link'); continue; }
    const before = await ui.ev('state.url'); await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q.x, y: q.y }); await sleep(60); const t0 = Date.now();
    for (const type of ['mousePressed', 'mouseReleased']) p.send('Input.dispatchMouseEvent', { type, x: q.x, y: q.y, button: 'left', clickCount: 1 }).catch(() => {});
    await until(() => ui.ev(`state.url!==${JSON.stringify(before)}&&state.url.startsWith('http')`), 9000, 'clique'); const url = await ui.ev('state.url'), swap = Date.now() - t0;
    const pg = await attach(await until(async () => (await list()).find((t) => t.url === url), 5000, 'página')); const f = await until(() => pg.ev(`(()=>{const f=performance.getEntriesByName('first-contentful-paint')[0];return f?performance.timeOrigin+f.startTime:0})()`), 9000, 'aparecer');
    if (f - t0 <= 20) instant++;
    console.log(host.padEnd(24), `prontas ${n} | aparece ${String(Math.max(0, Math.round(f - t0))).padStart(5)} ms (troca ${swap}) | RAM ${cost.ram} MB | baixou ${cost.mb.toFixed(1)} MB | CPU ${cost.cpu.toFixed(1)} s`);
  } catch (e) { console.log(host.padEnd(24), 'falhou:', e.message); }
}
if (process.env.EXIGIR) console.log(instant >= sites.length / 2 ? 'tudo certo' : `FALHOU só ${instant} de ${sites.length} links instantâneos`);
if (/ERRO DO PROGRAMA/.test(b.log())) console.log('ERRO INTERNO', b.log().slice(-600));
await b.stop(); clean(b.dir); process.exit(0);
