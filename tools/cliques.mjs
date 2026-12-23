// Clique em links de sites reais: tempo até a página nova aparecer. NAV_OFF=preabrir mede sem a pré-abertura.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const WAIT = Number(process.env.ESPERA) || 700;
const sites = (process.env.SITES || 'https://pt.wikipedia.org/wiki/Brasil,https://g1.globo.com/,https://www.uol.com.br/,https://www.amazon.com.br/gp/bestsellers,https://www.mercadolivre.com.br/ofertas,https://www.folha.uol.com.br/,https://www.terra.com.br/,https://www.tecmundo.com.br/').split(',');
const b = await launch(process.execPath, () => [root, 'https://example.com/'], { port: Number(process.env.PORTA) || 16000, env: { NAV_OFF: process.env.NAV_OFF || '' } });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await sleep(2500);
const list = async () => (await b.targets()).filter((t) => t.type !== 'iframe' && t.url.startsWith('http'));
for (const site of sites) {
  try {
    await ui.ev(`nav.cmd('navigate',${JSON.stringify(site)})`); const host = new URL(site).hostname;
    const src = await until(async () => (await list()).find((t) => t.url.includes(host.replace(/^www\./, ''))), 12000, 'abrir'); const p = await attach(src); await sleep(4000);
    const q = await p.ev(`(()=>{try{sessionStorage.setItem('teste-nav','ok')}catch{}
      for(const a of document.querySelectorAll('main a[href],article a[href],#mw-content-text a[href],a[href]')){const u=new URL(a.href,location.href);if(u.protocol!=='https:'||u.pathname.length<(location.hostname.includes('wikipedia')?8:35)||u.origin===location.origin&&u.pathname===location.pathname||/login|cart|Especial:|Ficheiro:|click1|mclics|\\/sspa\\//i.test(u.href)||u.origin!==location.origin&&u.search)continue;
      a.scrollIntoView({block:'center',behavior:'instant'});const r=a.getClientRects()[0];if(!r||r.width<30||r.height<10)continue;const x=r.x+Math.min(r.width/2,60),y=r.y+r.height/2;if(x<0||y<0||x>innerWidth||y>innerHeight)continue;const e=document.elementFromPoint(x,y);if(!e||e.closest('a')!==a)continue;return{x,y,href:u.href}}return null})()`);
    if (!q) { console.log(host.padEnd(26), 'sem link para testar'); continue; }
    const before = new Set((await list()).map((t) => t.id)); await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q.x, y: q.y }); await sleep(WAIT);
    await p.ev(`sessionStorage.setItem('teste-depois','ok')`).catch(() => {}); // gravado depois da pré-abertura
    const ready = (await list()).some((t) => !before.has(t.id)); const t0 = Date.now(); const old = await ui.ev('address.value');
    for (const type of ['mousePressed', 'mouseReleased']) p.send('Input.dispatchMouseEvent', { type, x: q.x, y: q.y, button: 'left', clickCount: 1 }).catch(() => {});
    await until(() => ui.ev(`address.value!==${JSON.stringify(old)}&&address.value.startsWith('http')`), 9000, 'clique');
    const url = await ui.ev('address.value'); const t = await until(async () => (await list()).find((x) => x.url === url), 5000, 'página'); const n = await attach(t);
    const f = await until(() => n.ev(`(()=>{const f=performance.getEntriesByName('first-contentful-paint')[0];return f?{t:performance.timeOrigin+f.startTime,s:location.origin===${JSON.stringify(new URL(q.href).origin)}?(sessionStorage.getItem('teste-nav')&&sessionStorage.getItem('teste-depois')):'',same:location.origin===${JSON.stringify(new URL(src.url).origin)}}:null})()`), 9000, 'aparecer');
    // A sincronização pode chegar um pouco depois, se a página nova estiver ocupada carregando.
    if (f.same && !f.s) f.s = await until(() => n.ev(`sessionStorage.getItem('teste-nav')&&sessionStorage.getItem('teste-depois')`), 3000).then((v) => v + ' (atrasada)', () => '');
    console.log(host.padEnd(26), 'pré-aberta:', ready ? 'sim' : 'não', '| aparece em', String(Math.max(0, Math.round(f.t - t0))).padStart(5), 'ms', f.same ? '| sessão ' + (f.s || 'PERDIDA') : '', '|', q.href.slice(0, 70));
  } catch (e) { console.log(new URL(site).hostname.padEnd(26), 'falhou:', e.message); }
}
console.log('navegador vivo:', b.proc.exitCode === null && !b.proc.signalCode); await b.stop(); clean(b.dir); process.exit(0);
