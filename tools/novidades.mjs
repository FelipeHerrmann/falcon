// Temas, configurações, gestão do histórico, previsão de endereços e páginas prontas.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const b = await launch(process.execPath, () => [root], { port: 26000 });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`!!document.body.dataset.color`)); await sleep(2500);
const T = async (n, f) => { try { await f(); } catch (e) { check(n, false, e.message.slice(0, 200)); } };
const type = async (t) => { await ui.ev(`address.focus();address.value=${JSON.stringify(t)};address.setSelectionRange(99,99);address.dispatchEvent(new InputEvent('input',{inputType:'insertText'}))`); };
const pages = async () => (await b.targets()).filter((t) => t.type === 'page' && t.url.startsWith('http')).map((t) => t.url);
await T('completar site nunca visitado', async () => { await type('tecnob'); await until(() => ui.ev(`address.value==='tecnoblog.net'`), 3000, 'tecnoblog'); check('completa site nunca visitado', true); });
await T('várias páginas prontas', async () => { await type('glob'); const list = await until(async () => { const p = await pages(); return p.length >= 3 && p; }, 9000, 'três páginas'); check('abre várias sugestões ao mesmo tempo', true, list.map((u) => new URL(u).host).join(', ')); });
await T('previsões', async () => { await type('receita de bol'); await until(() => ui.ev(`document.querySelectorAll('#suggest .item').length>=3`), 4000, 'pesquisas'); check('sugere pesquisas', true, await ui.ev(`document.querySelectorAll('#suggest .item b')[1].textContent`)); });
await T('privacidade', async () => { const r = await ui.ev(`Promise.all(['ana@teste.com','12345678','Senha123','https://x.com/a'].map(t=>nav.ask('previsoes',t))).then(l=>l.every(x=>!x.sites.length&&!x.searches.length))`); check('não envia e-mail, números, senha ou endereço', r); await type('nubank'); await sleep(1200); check('banco não abre antes do Enter', !(await pages()).some((u) => /nubank/.test(u))); });
await T('abre o previsto', async () => { await ui.ev(`document.activeElement.blur()`); await type('wikiped'); await sleep(200); await ui.ev(`document.getElementById('go').requestSubmit()`); await until(() => ui.ev(`/wikipedia/.test(state.url)&&!state.loading`), 12000, 'wikipédia'); check('Enter abre o site previsto', true, await ui.ev('state.url')); });
await T('temas', async () => {
  await ui.ev(`nav.cmd('settingsPage')`); await until(() => ui.ev(`!document.getElementById('settings').hidden&&document.querySelectorAll('.colors button').length===7`), 4000, 'configurações');
  const seen = new Set(); for (const c of ['areia', 'oceano', 'floresta', 'vinho', 'violeta', 'grafite', 'preto']) { await ui.ev(`document.querySelector('.colors [data-v=${c}]').click()`); await until(() => ui.ev(`document.body.dataset.color==='${c}'`), 2000, c); seen.add(await ui.ev(`getComputedStyle(document.body).backgroundColor+getComputedStyle(document.querySelector('#settings h2')).color`)); }
  check('sete temas diferentes', seen.size === 7, seen.size);
  await ui.ev(`nav.cmd('setting',{name:'theme',value:'light'})`); await sleep(400); check('modo claro', await ui.ev(`matchMedia('(prefers-color-scheme: light)').matches`)); await ui.ev(`nav.cmd('setting',{name:'speed',value:'inventado'})`); await sleep(100); check('valor inválido é recusado', (await ui.ev(`nav.ask('settings')`)).speed === 'maximo');
});
await T('histórico', async () => {
  await ui.ev(`nav.cmd('openHistory')`); await until(() => ui.ev(`document.querySelectorAll('#hlist .line').length>0`), 4000, 'lista');
  await ui.ev(`document.querySelector('#hview [data-v=sites]').click()`); await until(() => ui.ev(`/visita/.test(document.querySelector('#hlist small')?.textContent)`), 3000, 'sites'); check('histórico por site', true);
  await ui.ev(`document.querySelector('#hlist .item').click()`); await until(() => ui.ev(`!document.getElementById('hhost').hidden&&document.querySelector('#hlist input')`), 3000, 'filtro'); check('filtra um site', true);
  await ui.ev(`document.querySelector('#hlist input').click()`); await ui.ev(`document.getElementById('hpicked').click()`); await until(() => ui.ev(`!document.querySelector('#hlist .line')`), 3000, 'apagar'); check('apaga selecionadas', true);
});
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
