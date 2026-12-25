// Pesquisas do Google prontas antes do Enter. Usa o Google de verdade, com poucas pesquisas.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const b = await launch(process.execPath, () => [root], { port: 41000 });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`!!document.body.dataset.color`)); await sleep(2500);
const T = async (n, f) => { try { await f(); } catch (e) { check(n, false, e.message.slice(0, 200)); } };
const type = async (text) => { await ui.ev(`address.focus();address.value='';address.dispatchEvent(new InputEvent('input',{inputType:'deleteContent'}))`); for (const c of text) { await ui.send('Input.insertText', { text: c }); await sleep(70); } };
const searches = async () => (await b.targets()).filter((t) => t.type === 'page' && /google\.com(\.br)?\/(search|sorry)/.test(t.url)).map((t) => t.url);
const q = (u) => new URL(u).searchParams.get('q');
const enter = () => ui.ev(`document.getElementById('go').requestSubmit()`);
const hits = async () => (await ui.ev(`nav.ask('hits')`))?.kinds.find((k) => k.kind === 'pesquisa');
await T('pesquisa digitada', async () => {
  await type('quanto tempo até igrejinha'); const list = await until(async () => { const l = await searches(); return l.some((u) => q(u) === 'quanto tempo até igrejinha') && l; }, 6000, 'pesquisa escondida');
  check('pesquisa pronta antes do Enter', true, list.map(q).join(' | ')); check('sem captcha', !list.some((u) => /sorry/.test(u)));
  await sleep(4000); const t = Date.now(); await enter(); await until(() => ui.ev(`/google.*search/.test(state.url)&&!state.loading`), 5000, 'resultado'); check('Enter mostra a que já estava pronta', (await hits())?.used === 1, `${Date.now() - t} ms, ${JSON.stringify(await hits())}`);
});
await T('previsão', async () => {
  await type('previsão do tempo em por'); const l = await until(async () => { const x = (await searches()).map(q).filter((s) => /^previsão do tempo em por\S+/.test(s)); return x.length && x; }, 6000, 'previsão'); check('prepara a pesquisa que o Google prevê', true, l.join(' | '));
  await sleep(1500); await type(`  ${l[0].toUpperCase()}`); await sleep(300); await enter(); await until(async () => (await hits())?.used === 2, 3000, 'mesma pesquisa'); check('maiúsculas e espaços usam a mesma', true);
});
await T('limites', async () => {
  await type('youtub'); await sleep(1200); check('nome de site não vira pesquisa', !(await searches()).some((u) => q(u) === 'youtub'));
  await type('Senha123'); await sleep(1200); check('texto com cara de senha não é enviado', !(await searches()).some((u) => /senha123/i.test(u)));
  await ui.ev(`nav.cmd('setting',{name:'suggestions',value:false})`); await sleep(200); await type('receita de pão caseiro'); await sleep(1500); check('previsões desligadas: nada é enviado antes do Enter', !(await searches()).some((u) => /receita/.test(u)));
});
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
