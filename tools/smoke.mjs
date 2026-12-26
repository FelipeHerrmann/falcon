import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..');
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>P${q.url}</title><h1>banana ${q.url}</h1><input id=i><a id=a target=_blank href=/blank>x</a><script src="https://www.googletagmanager.com/gtm.js?id=GTM-TEST"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const start = (dir) => launch(process.execPath, () => [root], { port: 9333, env: { NAV_SUSPEND_MS: '3000', NAV_RAM_LIVRE: '1000000000' }, dir });
const uiOf = async (b) => { const u = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 15000, 'interface')); await until(() => u.ev(`document.querySelectorAll('.tab').length>0`), 15000, 'abas'); return u; };
const page = (b, p) => until(async () => (await b.targets()).find((t) => t.url === base + p), 8000, p);
const step = async (n, f) => { try { await f(); } catch (e) { check(n, false, e.message); } };
let b = await start(); let ui = await uiOf(b);
const go = (u) => ui.ev(`(()=>{address.value=${JSON.stringify(u)};document.getElementById('go').requestSubmit()})()`);
const tabs = () => ui.ev(`[...document.querySelectorAll('.tab')].map(e=>({t:e.querySelector('span').textContent,s:e.classList.contains('suspended'),a:e.getAttribute('aria-selected')==='true'}))`);
// Perfil novo: os filtros ainda estão baixando.
await until(() => ui.ev(`!/carregando/.test(document.getElementById('shield').getAttribute('aria-label'))`), 25000, 'filtros').catch((e) => console.log(e.message));
await step('navegar', async () => {
  await go(base + '/1'); let p = await attach(await page(b, '/1')); await sleep(1200);
  check('navegar', (await tabs())[0].t === 'P/1');
  const s = await ui.ev(`document.getElementById('shield').getAttribute('aria-label')`); check('bloqueador', s === '2 bloqueados', s);
  check('página sem acesso ao Node', await p.ev(`typeof require==='undefined'&&typeof nav==='undefined'&&typeof process==='undefined'`));
  const ua = await p.ev('navigator.userAgent'); check('user agent', !/Electron|navegador/.test(ua), ua);
  await go(base + '/2'); await page(b, '/2'); await until(() => ui.ev(`state.url==='${base}/2'&&!state.loading`), 5000, 'chegar em /2');
  await ui.ev(`document.getElementById('back').click()`); await page(b, '/1'); check('voltar', true);
  p = await attach(await page(b, '/1')); await p.ev(`document.getElementById('i').value='texto';document.getElementById('a').click()`);
  await page(b, '/blank'); await sleep(300); let t = await tabs(); check('link abre nova aba', t.length === 2 && t[1].a);
});
await step('suspender', async () => {
  await until(async () => (await tabs())[0].s, 12000, 'suspensão'); check('suspender', !(await b.targets()).some((t) => t.url === base + '/1'));
  await ui.ev(`document.querySelectorAll('.tab')[0].click()`); const p = await attach(await page(b, '/1')); await sleep(700);
  check('acordar com histórico', await ui.ev(`state.canForward`)); check('formulário preservado', (await p.ev(`document.getElementById('i').value`)) === 'texto');
});
await step('bloqueio sempre ligado', async () => {
  await ui.ev(`document.getElementById('shield').click()`); await sleep(800);
  const s = await ui.ev(`document.getElementById('shield').getAttribute('aria-label')`); check('bloqueio sempre ligado', s === '2 bloqueados', s);
});
await step('erro', async () => {
  await ui.ev(`document.getElementById('new').click()`); await sleep(300); await go('http://127.0.0.1:1/'); 
  await until(() => ui.ev(`!document.getElementById('error').hidden`), 8000, 'tela de erro'); check('tela de erro', true, await ui.ev(`document.getElementById('errdesc').textContent`));
  await ui.ev(`document.querySelectorAll('.tab')[2].querySelector('button').click()`); await sleep(300); check('fechar aba', (await tabs()).length === 2);
});
await step('autocompletar', async () => {
  const key = async (t) => { await ui.send('Input.insertText', { text: t }); await sleep(250); };
  const bar = () => ui.ev(`JSON.stringify([address.value,address.selectionStart,document.activeElement===address,document.hasFocus()])`);
  await ui.ev(`address.focus();address.select()`); await key('12'); const v = JSON.parse(await bar());
  check('completa o site mais visitado', v[0] === base.slice(7) && v[1] === 2 && v[2], JSON.stringify(v));
  check('sugestões abertas', await ui.ev(`!document.getElementById('suggest').hidden&&document.querySelectorAll('.item').length>0`));
  await key('7'); const w = JSON.parse(await bar()); check('continua digitando com a lista aberta', w[0] === base.slice(7) && w[1] === 3 && w[2], JSON.stringify(w));
  await ui.ev(`document.getElementById('go').requestSubmit()`); await page(b, '/'); check('abre o completado', await ui.ev(`document.getElementById('suggest').hidden`));
});
await step('histórico', async () => {
  await ui.ev(`nav.cmd('openHistory')`); await sleep(500); const h = await ui.ev(`[...document.querySelectorAll('#hlist .item b')].map(e=>e.textContent)`);
  check('página de histórico', h.includes('P/1') && h.includes('P/2') && !h.some((x) => /Erro/.test(x)), JSON.stringify(h));
  await ui.ev(`document.querySelector('#hlist .line > button:last-child').click()`); await sleep(300); check('remover item', (await ui.ev(`document.querySelectorAll('#hlist .line').length`)) === h.length - 1);
  check('modo escuro na interface', await ui.ev(`matchMedia('(prefers-color-scheme: dark)').matches`));
  const p = await attach((await b.targets()).find((t) => t.url === base + '/')); check('modo escuro nos sites', await p.ev(`matchMedia('(prefers-color-scheme: dark)').matches`));
  await ui.ev(`[...document.querySelectorAll('.tab')].at(-1).querySelector('button').click()`); await sleep(300);
});
await sleep(1200); const log = b.log(); await b.stop();
await step('restaurar', async () => { b = await start(b.dir); ui = await uiOf(b); await sleep(700); const t = await tabs(); check('restaurar abas', t.length === 2 && t.filter((x) => x.s).length === 1, JSON.stringify(t)); await b.stop(); });
srv.close(); clean(b.dir);
const errs = log.split('\n').filter((l) => /Error|exception|Falha|indispon/i.test(l)); if (errs.length) console.log('LOG:\n' + errs.slice(0, 12).join('\n'));
console.log(bad ? `${bad} falha(s)` : 'tudo certo'); process.exit(bad ? 1 : 0);
