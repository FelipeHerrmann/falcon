// Cliques rápidos com trajeto de mouse parecido com o de uma pessoa, e aba suspensa. NAV_OFF=mira compara.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const t00 = Date.now(); const root = path.resolve(import.meta.dirname, '..'); const N = Number(process.env.N ?? 4);
const sites = (process.env.SITES || 'https://pt.wikipedia.org/wiki/Brasil,https://www.uol.com.br/,https://www.terra.com.br/').split(',');
const b = await launch(process.execPath, () => [root, 'https://example.com/'], { port: Number(process.env.PORTA) || 17000, env: { NAV_OFF: process.env.NAV_OFF || '' } });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await sleep(2500);
const list = async () => (await b.targets()).filter((t) => t.type !== 'iframe' && t.url.startsWith('http')); const all = [], lead = [];
for (const site of sites) for (let i = 0; i < N; i++) {
  try {
    await ui.ev(`nav.cmd('navigate',${JSON.stringify(site)})`); await sleep(400);
    const src = await until(async () => { const u = await ui.ev('address.value'); return u.includes(new URL(site).hostname) && (await list()).find((t) => t.url === u); }, 12000, 'abrir'); const p = await attach(src); await sleep(1800);
    const q = await p.ev(`(()=>{const ok=[];for(const a of document.querySelectorAll('main a[href],article a[href],a[href]')){const u=new URL(a.href,location.href);if(u.protocol!=='https:'||u.search||u.pathname.length<(location.hostname.includes('wikipedia')?8:35)||u.pathname===location.pathname||/login|cart|Especial:|Ficheiro:/i.test(u.href)||u.origin!==location.origin&&!u.hostname.endsWith(location.hostname.replace(/^www/,'')))continue;
      const r=a.getClientRects()[0];if(!r||r.width<30||r.height<10)continue;const x=r.x+Math.min(r.width/2,60),y=r.y+r.height/2;if(x<0||y<0||x>innerWidth||y>innerHeight)continue;if(document.elementFromPoint(x,y)?.closest('a')!==a)continue;ok.push({x,y,href:u.href})}return ok[Math.floor(ok.length*${(i + 0.5) / N})]||null})()`);
    if (!q) { console.log(new URL(site).hostname, 'sem link'); break; }
    // Aceleração e freada suaves (movimento humano típico), 420 px em 400 ms, e clique 70 ms depois.
    const ang = 0.7 + i * 1.4, x0 = Math.min(1300, Math.max(5, q.x + 420 * Math.cos(ang))), y0 = Math.min(640, Math.max(5, q.y + 420 * Math.sin(ang)));
    const st = performance.now(); for (;;) { const k = Math.min(1, (performance.now() - st) / 400), s = k ** 3 * (10 - 15 * k + 6 * k * k); await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (q.x - x0) * s, y: y0 + (q.y - y0) * s }); if (k === 1) break; await sleep(12); }
    await sleep(70); const old = await ui.ev('address.value'); const t0 = Date.now();
    for (const type of ['mousePressed', 'mouseReleased']) p.send('Input.dispatchMouseEvent', { type, x: q.x, y: q.y, button: 'left', clickCount: 1 }).catch(() => {});
    await until(() => ui.ev(`address.value!==${JSON.stringify(old)}&&address.value.startsWith('http')`), 9000, 'clique');
    const n = await attach(await until(async () => { const u = await ui.ev('address.value'); return (await list()).find((x) => x.url === u); }, 5000, 'página'));
    const f = await until(() => n.ev(`(()=>{const f=performance.getEntriesByName('first-contentful-paint')[0];return f&&{f:performance.timeOrigin+f.startTime,o:performance.timeOrigin}})()`), 9000, 'aparecer');
    if (process.env.V) console.log(new URL(site).hostname, i, Math.round((Date.now() - t00) / 1000) + 's', Math.round(t0 - f.o), Math.round(f.f - t0));
    all.push(Math.max(0, Math.round(f.f - t0))); lead.push(Math.round(t0 - f.o));
  } catch (e) { console.log(new URL(site).hostname, 'falhou:', e.message); }
}
const med = (l) => [...l].sort((a, c) => a - c)[l.length >> 1]; if (N) console.log(`clique rápido [${process.env.NAV_OFF || 'com previsão'}] começou`, med(lead), 'ms antes do clique', lead.join(' '), '| aparece em', med(all), 'ms', all.join(' '));
await b.stop(); clean(b.dir);
// Aba suspensa: carrega ao passar o mouse e volta a dormir se ninguém clicar.
if (!process.env.NAV_OFF && !process.env.SO_CLIQUE) {
  const c = await launch(process.execPath, () => [root, 'https://pt.wikipedia.org/wiki/Brasil'], { port: 17500, env: { NAV_SUSPEND_MS: '4000', NAV_RAM_LIVRE: '2200000000' } });
  const u = await attach(await until(async () => (await c.targets()).find((t) => t.url.startsWith('file:')))); await until(() => u.ev(`document.querySelector('.tab span')?.textContent.includes('Brasil')`), 15000); await u.ev(`document.getElementById('new').click()`);
  const zz = () => u.ev(`!!document.querySelector('.tab.suspended')`); await until(zz, 20000, 'suspender');
  await u.ev(`document.querySelector('.tab').dispatchEvent(new MouseEvent('mouseenter'))`); const woke = await until(async () => !(await zz()), 3000).then(() => true, () => false);
  const back = await until(zz, 20000).then(() => true, () => false); await u.ev(`document.querySelector('.tab').dispatchEvent(new MouseEvent('mouseenter'))`); await sleep(1500); await u.ev(`document.querySelector('.tab').click()`); await sleep(400);
  const pg = (await c.targets()).find((t) => t.url.includes('wiki/Brasil')); const vis = pg && await (await attach(pg)).ev(`document.visibilityState==='visible'&&document.readyState`);
  const ok = woke && back && vis; console.log(ok ? 'ok  ' : 'FALHOU', 'aba suspensa', { acordou: woke, dormiu: back, clique: vis }); await c.stop(); clean(c.dir); process.exit(ok ? 0 : 1);
}
process.exit(0);
