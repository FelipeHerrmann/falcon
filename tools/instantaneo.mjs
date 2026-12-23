// Pré-abertura no uso real: digitar numa aba já ocupada, Voltar/Avançar e resultado do Google.
import { DatabaseSync } from 'node:sqlite'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const b = await launch(process.execPath, () => [root, 'https://example.com/'], { port: 9351, env: { NAV_OFF: process.env.NAV_OFF || '' } });
const T = async (n, f) => { try { await f(); } catch (e) { check(n, false, e.message); } };
const find = (h) => until(async () => (await b.targets()).find((t) => t.type !== 'iframe' && !t.url.startsWith('file:') && t.url.includes(h)), 12000, h);
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`address.value.includes('example.com')`), 15000, 'início'); await sleep(2500);
const state = () => ui.ev(`({url:address.value,back:!document.getElementById('back').disabled,fwd:!document.getElementById('forward').disabled,tab:document.querySelector('.tab span').textContent})`);
const type = async (t) => { await ui.ev('address.focus();address.select()'); await ui.send('Input.insertText', { text: t }); };
const timing = `(()=>{if(!location.hostname.endsWith('amazon.com.br'))return null;const n=performance.getEntriesByType('navigation')[0],f=performance.getEntriesByName('first-contentful-paint')[0];return n.loadEventEnd&&f?{o:performance.timeOrigin,fcp:f.startTime,load:n.loadEventEnd}:null})()`;
await T('amazon', async () => {
  await type('ama'); await sleep(200); check('completa sem histórico', (await ui.ev('address.value')) === 'amazon.com.br', await ui.ev('address.value')); await sleep((Number(process.env.ESPERA) || 1800) - 200);
  check('digitação mantida', await ui.ev('document.activeElement===address && document.hasFocus()'));
  const t0 = await ui.ev(`(document.getElementById('go').requestSubmit(),Date.now())`); const p = await attach(await find('amazon.com.br')); const r = await until(() => p.ev(timing), 15000, 'amazon');
  console.log('     Amazon, do Enter: aparece', Math.max(0, Math.round(r.o + r.fcp - t0)), 'ms, carrega', Math.max(0, Math.round(r.o + r.load - t0)), 'ms'); await sleep(500);
  const s = await state(); check('aba trocada com Voltar ligado', s.url.includes('amazon.com.br') && s.back && !s.fwd, JSON.stringify(s)); check('página visível', await p.ev(`document.visibilityState==='visible'&&innerWidth>1000`));
});
await T('voltar', async () => {
  await ui.ev(`document.getElementById('back').click()`); await until(() => ui.ev(`address.value.includes('example.com')`), 3000, 'voltar'); let s = await state(); check('Voltar', s.fwd && !s.back, JSON.stringify(s));
  await ui.ev(`document.getElementById('forward').click()`); await until(() => ui.ev(`address.value.includes('amazon.com.br')`), 3000, 'avançar'); s = await state(); check('Avançar', s.back && !s.fwd, JSON.stringify(s));
});
await T('google', async () => {
  await ui.ev(`nav.cmd('navigate','https://www.google.com/search?q=wikipedia+brasil')`); const g = await attach(await find('google.com/search')); await sleep(3000);
  const q = await g.ev(`(()=>{for(const a of document.querySelectorAll('a[href]')){const h=new URL(a.href).hostname;if(/youtube/.test(h)||/aclk/.test(a.href)||!a.querySelector('h3'))continue;a.scrollIntoView({block:'center',behavior:'instant'});const r=a.getBoundingClientRect();if(r.width<50||r.height<10)continue;return{href:a.href,x:r.left+20,y:r.top+r.height/2}}return null})()`);
  if (!q) return console.log((await g.ev('document.body.innerText')).slice(0, 500), await g.ev(`[...document.querySelectorAll('h3')].slice(0,3).map(h=>h.closest('a')?.outerHTML.slice(0,200)).join(' || ')`)) || console.log('     Google não mostrou resultados (pode ser verificação de robô):', await g.ev('location.href+" "+document.title'));
  await g.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q.x, y: q.y }); await sleep(1500); const known = /google\.com|^file:|amazon|example/; const ready = (await b.targets()).filter((t) => t.type !== 'iframe' && t.url.startsWith('http') && !known.test(t.url)).map((t) => t.url).join(' '); if (ready) check('resultado pré-aberto', true, ready); else console.log('     resultado ainda não respondeu em 1,5 s (site lento)');
  const t0 = Date.now(); for (const type of ['mousePressed', 'mouseReleased']) g.send('Input.dispatchMouseEvent', { type, x: q.x, y: q.y, button: 'left', clickCount: 1 }).catch(() => {});
  await until(() => ui.ev(`!address.value.includes('google.com')`), 6000, 'clique'); const took = Date.now() - t0; if (ready) check('clique usa a página pronta', took < 300, took + ' ms'); else console.log('     clique sem página pronta', took, 'ms'); check('Voltar para a busca', (await state()).back);
});
console.log(b.log().split('\n').filter((l) => /Error|TypeError|Uncaught/.test(l)).slice(0, 5).join('\n')); await b.stop();
const db = new DatabaseSync(path.join(b.dir, 'historico.db')); console.log('histórico:', db.prepare('select url,visits from urls').all().map((r) => r.url.slice(0, 60) + ' x' + r.visits).join(' | ')); db.close(); clean(b.dir);
console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
