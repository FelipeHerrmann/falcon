// Temas, configurações, gestão do histórico, previsão de endereços e páginas prontas.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const b = await launch(process.execPath, () => [root], { port: 26000 });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`!!document.body.dataset.color`)); await sleep(2500);
const T = async (n, f) => { try { await f(); } catch (e) { check(n, false, e.message.slice(0, 200)); } };
const type = async (t) => { await ui.ev(`address.focus();address.value=${JSON.stringify(t)};address.setSelectionRange(99,99);address.dispatchEvent(new InputEvent('input',{inputType:'insertText'}))`); };
const pages = async () => (await b.targets()).filter((t) => t.type === 'page' && t.url.startsWith('http')).map((t) => t.url);
await T('completar site nunca visitado', async () => { await type('tecnob'); await until(() => ui.ev(`address.value==='tecnoblog.net'`), 3000, 'tecnoblog'); check('completa site nunca visitado', true); });
// Na bateria há 2 vagas e uma fica reservada para o mouse: a digitação prepara 1.
const fs = await import('node:fs'); const plugged = fs.readdirSync('/sys/class/power_supply').filter((n) => fs.existsSync(`/sys/class/power_supply/${n}/online`)).map((n) => fs.readFileSync(`/sys/class/power_supply/${n}/online`, 'utf8').trim()); const want = plugged.length && !plugged.includes('1') ? 1 : 3;
await T('várias páginas prontas', async () => { await type('glob'); const list = await until(async () => { const p = await pages(); return p.length >= want && p; }, 9000, want + ' páginas'); check('abre várias sugestões ao mesmo tempo', true, list.map((u) => new URL(u).host).join(', ')); });
await T('previsões', async () => { await type('receita de bol'); await until(() => ui.ev(`document.querySelectorAll('#suggest .item').length>=3`), 4000, 'pesquisas'); check('sugere pesquisas', true, await ui.ev(`document.querySelectorAll('#suggest .item b')[1].textContent`)); });
await T('privacidade', async () => { const r = await ui.ev(`Promise.all(['ana@teste.com','12345678','Senha123','https://x.com/a'].map(t=>nav.ask('previsoes',t))).then(l=>l.every(x=>!x.sites.length&&!x.searches.length))`); check('não envia e-mail, números, senha ou endereço', r); await type('nubank'); await sleep(1200); check('banco não abre antes do Enter', !(await pages()).some((u) => /nubank/.test(u))); });
await T('abre o previsto', async () => { await ui.ev(`document.activeElement.blur()`); await type('wikiped'); await sleep(200); await ui.ev(`document.getElementById('go').requestSubmit()`); await until(() => ui.ev(`/wikipedia/.test(state.url)&&!state.loading`), 12000, 'wikipédia'); check('Enter abre o site previsto', true, await ui.ev('state.url')); });
await T('temas', async () => {
  await ui.ev(`nav.cmd('settingsPage')`); await until(() => ui.ev(`!document.getElementById('settings').hidden&&document.querySelectorAll('.colors button').length===8`), 4000, 'configurações');
  const seen = new Set(); for (const c of ['areia', 'oceano', 'floresta', 'vinho', 'violeta', 'grafite', 'preto', 'void']) { await ui.ev(`document.querySelector('.colors [data-v=${c}]').click()`); await until(() => ui.ev(`document.body.dataset.color==='${c}'`), 2000, c); seen.add(await ui.ev(`getComputedStyle(document.body).backgroundColor+getComputedStyle(document.querySelector('#settings h2')).color`)); }
  check('oito temas diferentes', seen.size === 8, seen.size);
  await ui.ev(`nav.cmd('setting',{name:'theme',value:'light'})`); await sleep(400); check('modo claro', await ui.ev(`matchMedia('(prefers-color-scheme: light)').matches`)); await ui.ev(`nav.cmd('setting',{name:'speed',value:'inventado'})`); await sleep(100); check('valor inválido é recusado', (await ui.ev(`nav.ask('settings')`)).speed === 'maximo');
});
await T('fontes, relógio e compacto', async () => {
  const w = new Set(); for (const f of ['sistema', 'inter', 'manrope', 'outfit', 'grotesk', 'mono', 'lora']) { await ui.ev(`nav.cmd('setting',{name:'font',value:'${f}'})`); await until(() => ui.ev(`document.body.dataset.font==='${f}'`), 2000, f); await ui.ev(`document.fonts.ready.then(()=>1)`); await sleep(120); w.add(await ui.ev(`(()=>{const s=document.createElement('span');s.textContent='Navegador Falcon 12:45 rápido';s.style.cssText='position:absolute;font-size:60px;white-space:nowrap';document.body.append(s);const x=s.getBoundingClientRect().width;s.remove();return x})()`)); }
  check('fontes carregam e são diferentes', w.size >= 6, w.size);
  await ui.ev(`nav.cmd('setting',{name:'barSize',value:52})`); await until(() => ui.ev(`document.querySelector('header').offsetHeight===52`), 2000, 'compacto');
  await ui.ev(`nav.cmd('activate',state.tabs[0].id)`); const pg = await attach(await until(async () => { const u = await ui.ev('state.url'); return u && (await b.targets()).find((t) => t.url === u); }, 5000, 'aba com site')); await sleep(500);
  const total = await ui.ev('innerHeight'), h = await pg.ev('innerHeight'); check('página ganha o espaço da barra baixa', h === total - 52, `${h} de ${total}`);
  await ui.ev(`nav.cmd('setting',{name:'barSize',value:84})`); await sleep(500); check('volta ao normal', await pg.ev('innerHeight') === total - 84);
});
await T('favoritos', async () => {
  const url = await ui.ev('state.url'); check('sem escudo e sem avançar', await ui.ev(`document.getElementById('shield').hidden&&!document.getElementById('forward')`));
  await ui.ev(`document.getElementById('star').click()`); await until(() => ui.ev(`state.starred&&document.querySelectorAll('#favbar button').length===1&&document.querySelector('header').offsetHeight===114`), 3000, 'barra de favoritos'); check('estrela guarda e a barra aparece', true);
  await ui.ev(`nav.cmd('openTab','https://example.com/')`); await until(() => ui.ev(`state.tabs.some(t=>/Example/.test(t.title))`), 9000, 'segundo site'); await ui.ev(`nav.cmd('activate',state.tabs.find(t=>/Example/.test(t.title)).id)`); await until(() => ui.ev(`/example/.test(state.url)`), 3000); await ui.ev(`nav.cmd('star')`); await until(() => ui.ev(`document.querySelectorAll('#favbar button').length===2`), 3000);
  await ui.ev(`nav.cmd('moveFavorite',{url:'https://example.com/',target:${JSON.stringify(url)}})`); await until(() => ui.ev(`/Example/.test(document.querySelector('#favbar button').textContent)`), 3000, 'ordem'); check('muda a ordem', true);
  check('recusa endereço inválido', !(await ui.ev(`nav.ask('editFavorite',{url:'https://example.com/',title:'x',to:'javascript:alert(1)'})`))); check('edita', await ui.ev(`nav.ask('editFavorite',{url:'https://example.com/',title:'Meu exemplo',to:'example.com/a'})`));
  await type('meu exem'); await until(() => ui.ev(`/Meu exemplo/.test(document.getElementById('suggest').textContent)`), 3000, 'sugestão'); check('aparece ao digitar', true); await ui.ev('document.activeElement.blur()');
  await ui.ev(`nav.cmd('removeFavorite','https://example.com/a')`); await ui.ev(`nav.cmd('removeFavorite',${JSON.stringify(url)})`); await until(() => ui.ev(`document.querySelector('header').offsetHeight===84`), 3000, 'barra some'); check('remove, e a barra vazia some', true);
});
await T('tema próprio e destaque', async () => {
  await ui.ev(`nav.cmd('settingsPage')`); await until(() => ui.ev(`!document.getElementById('settings').hidden&&!!document.getElementById('newtheme')`), 4000, 'configurações'); await ui.ev(`document.querySelector('.colors [data-v=oceano]').click()`); await sleep(400);
  const accent = () => ui.ev(`current('--accent')`); const hex = (label, v) => ui.ev(`(()=>{const i=document.querySelector('[aria-label="${label}, código"]');i.value='${v}';i.dispatchEvent(new Event('input'))})()`);
  await hex('Cor do destaque', '#ff8800'); await until(() => ui.ev(`state.accent==='#ff8800'`), 3000, 'gravar a cor'); check('cor do destaque', (await accent()) === '#ff8800' && (await ui.ev(`nav.ask('settings')`)).accent === '#ff8800');
  await ui.ev(`document.getElementById('newtheme').click()`); await hex('Fundo', '#102030'); await hex('Destaque', '#00ffaa'); check('mostra antes de salvar', (await accent()) === '#00ffaa'); await ui.ev(`document.querySelector('.editor .name').value='Meu teste';[...document.querySelectorAll('.editor button')].find(b=>b.textContent==='Salvar tema').click()`);
  await until(() => ui.ev(`state.custom?.name==='Meu teste'&&/Meu teste/.test(document.getElementById('mine')?.textContent)`), 3000, 'tema salvo'); check('tema próprio salvo e em uso', (await ui.ev(`current('--bg')`)) === '#102030'); await ui.ev(`nav.cmd('setting',{name:'color',value:'areia'})`); await sleep(200); check('volta a um tema pronto', (await ui.ev(`current('--bg')`)) !== '#102030');
});
await T('histórico', async () => {
  await ui.ev(`nav.cmd('openHistory')`); await until(() => ui.ev(`document.querySelectorAll('#hlist .line').length>0`), 4000, 'lista');
  await ui.ev(`document.querySelector('#hview [data-v=sites]').click()`); await until(() => ui.ev(`/visita/.test(document.querySelector('#hlist small')?.textContent)`), 3000, 'sites'); check('histórico por site', true);
  await ui.ev(`document.querySelector('#hlist .item').click()`); await until(() => ui.ev(`!document.getElementById('hhost').hidden&&document.querySelector('#hlist input')`), 3000, 'filtro'); check('filtra um site', true);
  await ui.ev(`document.querySelector('#hlist input').click()`); await ui.ev(`document.getElementById('hpicked').click()`); await until(() => ui.ev(`!document.querySelector('#hlist .line')`), 3000, 'apagar'); check('apaga selecionadas', true);
});
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
