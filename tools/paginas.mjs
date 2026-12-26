// Páginas de downloads, histórico e configurações: o que aparece e o que cada botão faz.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const T = async (n, f) => { try { await f(); check(n, true); } catch (e) { check(n, false, e.message); } };
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/arquivo/')) {
    const name = q.url.split('/').pop(), slow = name.includes('lento'), total = slow ? 30e6 : 300000;
    r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name}"`, 'content-length': total });
    if (!slow) return r.end(Buffer.alloc(total));
    let sent = 0; const t = setInterval(() => { if (sent >= total || r.destroyed) { clearInterval(t); return r.end(); } r.write(Buffer.alloc(100000)); sent += 100000; }, 100); return;
  }
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<title>Página ${q.url}</title><h1>${q.url}</h1>`);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}`;
const down = fs.mkdtempSync(path.join(os.tmpdir(), 'baixados-')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
const start = async () => { const b = await launch(process.execPath, () => [root], { port: 30000, dir, env: { NAV_DOWNLOADS: down } }); const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 20000)); await until(() => ui.ev('state.tabs?.length > 0')); return { b, ui }; };
let { b, ui } = await start();
const items = () => ui.ev(`nav.ask('downloadList')`);
const find = async (name) => (await items()).find((d) => d.name === name);
const card = (name) => `[...document.querySelectorAll('#dlist .dl')].find((l) => l.querySelector('b').textContent === '${name}')`;
const press = (name, text) => ui.ev(`[...${card(name)}.querySelectorAll('.acts button')].find((b) => b.textContent === '${text}').click()`);
await ui.ev(`nav.cmd('navigate','${U}/a')`); const page = await attach(await until(async () => (await b.targets()).find((t) => t.url === U + '/a'), 8000));
const get = (f) => page.ev(`(()=>{const a=document.createElement('a');a.href='/arquivo/${f}';document.body.append(a);a.click()})()`);

await T('a página de downloads abre', async () => {
  await ui.ev(`nav.cmd('downloads')`); // o mesmo comando do Ctrl+J e do menu (o teclado simulado não passa pelos atalhos)
  await until(() => ui.ev(`!document.getElementById('downloads').hidden && state.page === 'downloads'`), 4000, 'página');
  await until(() => ui.ev(`!!document.querySelector('#dlist .empty')`), 3000, 'lista vazia');
});
await T('download pronto aparece com Abrir', async () => {
  await get('relatorio.pdf'); await until(async () => (await find('relatorio.pdf'))?.state === 'completed', 8000, 'baixar');
  await until(() => ui.ev(`!!${card('relatorio.pdf')} && [...${card('relatorio.pdf')}.querySelectorAll('button')].some((b) => b.textContent === 'Abrir')`), 4000, 'linha');
  if (!(await ui.ev(`document.querySelector('#dlist h2').textContent.startsWith('Hoje')`))) throw new Error('sem o dia');
});
await T('pausar, continuar e cancelar', async () => {
  await get('video-lento.mp4'); await until(async () => (await find('video-lento.mp4'))?.state === 'progressing', 5000, 'começar');
  await until(() => ui.ev(`!!${card('video-lento.mp4')}`), 3000, 'linha'); await sleep(400);
  await press('video-lento.mp4', 'Pausar'); await until(async () => (await find('video-lento.mp4'))?.state === 'paused', 3000, 'pausar');
  const a = (await find('video-lento.mp4')).received; await sleep(800); if ((await find('video-lento.mp4')).received !== a) throw new Error('continuou baixando pausado');
  await until(() => ui.ev(`${card('video-lento.mp4')}.textContent.includes('Continuar')`), 2000, 'botão continuar');
  await press('video-lento.mp4', 'Continuar'); await until(async () => (await find('video-lento.mp4'))?.state === 'progressing', 3000, 'continuar');
  await until(() => ui.ev(`${card('video-lento.mp4')}.querySelector('.bar i').style.width !== '0%'`), 3000, 'barra');
  await until(() => ui.ev(`${card('video-lento.mp4')}.textContent.includes('Cancelar')`), 2000, 'botão cancelar');
  await press('video-lento.mp4', 'Cancelar'); await until(async () => (await find('video-lento.mp4'))?.state === 'cancelled', 3000, 'cancelar');
  await until(() => ui.ev(`${card('video-lento.mp4')}.textContent.includes('Baixar de novo')`), 3000, 'baixar de novo');
});
await T('arquivo apagado: Baixar de novo traz de volta', async () => {
  fs.rmSync(path.join(down, 'relatorio.pdf')); await ui.ev(`nav.cmd('downloads')`); await ui.ev(`document.getElementById('dsearch').oninput()`);
  await until(() => ui.ev(`${card('relatorio.pdf')}.classList.contains('gone')`), 3000, 'riscado');
  await press('relatorio.pdf', 'Baixar de novo'); await until(() => fs.existsSync(path.join(down, 'relatorio.pdf')), 8000, 'arquivo de volta');
  await until(async () => (await items()).filter((d) => d.name === 'relatorio.pdf').length === 1, 3000, 'uma linha só');
});
await T('tirar da lista', async () => {
  await until(() => ui.ev(`!!${card('video-lento.mp4')}?.querySelector('.x')`), 3000);
  await ui.ev(`${card('video-lento.mp4')}.querySelector('.x').click()`); await until(async () => !(await find('video-lento.mp4')), 3000, 'sair da lista');
});
await T('a lista continua depois de fechar', async () => {
  await get('outro-lento.iso'); await until(async () => (await find('outro-lento.iso'))?.state === 'progressing', 5000); await sleep(1200);
  await b.stop(); ({ b, ui } = await start());
  const l = await items();
  if (l.find((d) => d.name === 'relatorio.pdf')?.state !== 'completed') throw new Error(JSON.stringify(l));
  if (l.find((d) => d.name === 'outro-lento.iso')?.state !== 'interrupted') throw new Error('o que baixava ao fechar deveria aparecer como interrompido');
});
await T('histórico: dia, endereço inteiro e remover', async () => {
  for (const p of ['/b', '/c']) { await ui.ev(`nav.cmd('navigate','${U}${p}')`); await sleep(500); }
  await ui.ev(`nav.cmd('openHistory')`); await until(() => ui.ev(`document.querySelectorAll('#hlist .line').length > 0`), 4000, 'linhas');
  if (!(await ui.ev(`document.querySelector('#hlist h2').textContent.startsWith('Hoje')`))) throw new Error('sem o dia');
  const n = await ui.ev(`document.querySelectorAll('#hlist .line').length`);
  await ui.ev(`document.querySelector('#hlist .line .x').click()`); await sleep(300);
  if ((await ui.ev(`document.querySelectorAll('#hlist .line').length`)) !== n - 1) throw new Error('não removeu');
  await ui.ev(`document.querySelector('#hview [data-v=sites]').click()`); await until(() => ui.ev(`document.querySelector('#hlist .line small')?.textContent.includes('visita')`), 3000, 'sites: ' + await ui.ev(`document.getElementById('hlist').innerText.slice(0, 200)`));
});
await T('configurações em sete seções, com a pasta dos downloads', async () => {
  await ui.ev(`nav.cmd('settingsPage')`); await until(() => ui.ev(`document.querySelectorAll('#snav button').length === 7`), 4000, 'sete seções');
  await ui.ev(`document.querySelector('#snav [data-v=downloads]').click()`); await sleep(200);
  if (!(await ui.ev(`document.querySelector('#sbody > div:not([hidden])').textContent.includes(${JSON.stringify(down)})`))) throw new Error('pasta não aparece');
  await ui.ev(`document.querySelector('[aria-label="Perguntar onde salvar"]').click()`); await sleep(300);
  if (!(await ui.ev(`nav.ask('settings')`)).askSave) throw new Error('opção não gravou');
  await ui.ev(`document.querySelector('[aria-label="Perguntar onde salvar"]').click()`);
  const sizes = await ui.ev(`[...document.querySelectorAll('#sbody > div')].map((p) => p.querySelectorAll('.option').length)`);
  if (Math.max(...sizes) > 8) throw new Error('uma seção ainda está cheia demais: ' + sizes);
});
await T('nomes e endereços compridos não tiram as páginas da tela', async () => {
  const long = '/' + 'x'.repeat(1500), url = U + long;
  await ui.ev(`nav.cmd('navigate','${url}')`); await until(() => ui.ev(`state.url === '${url}' && !state.loading`), 8000, 'abrir'); await sleep(600);
  const p = await attach(await until(async () => (await b.targets()).find((t) => t.url === url), 4000)); await p.ev(`(()=>{const a=document.createElement('a');a.href='/arquivo/${'n'.repeat(200)}.pdf';document.body.append(a);a.click()})()`);
  await until(async () => (await items()).some((d) => d.name.startsWith('nnn') && d.state === 'completed'), 8000, 'baixar'); await ui.ev(`nav.cmd('star')`); await sleep(300);
  for (const [cmd, box, line] of [['openHistory', 'history', '#hlist .line'], ['downloads', 'downloads', '#dlist .dl'], ['openFavorites', 'favorites', '#flist .line']]) {
    if (cmd === 'openFavorites') await ui.ev(`document.getElementById('downloads').hidden=true;document.getElementById('favorites').hidden=false;drawFavorites()`); else await ui.ev(`nav.cmd('${cmd}')`);
    await until(() => ui.ev(`!!document.querySelector('${line}')?.offsetWidth`), 4000, box); // à mostra: as linhas de uma visita anterior continuam na página
    const r = await ui.ev(`(()=>{const o=[];for(const e of [document.getElementById('${box}'),...document.querySelectorAll('${line}')]){const q=e.getBoundingClientRect();if(q.left<0||q.right>innerWidth||!q.width)o.push([Math.round(q.left),Math.round(q.right)])}return{fora:o,larg:document.documentElement.scrollWidth-innerWidth,rol:scrollX}})()`);
    if (r.fora.length || r.larg > 0 || r.rol) throw new Error(box + ' fora da tela: ' + JSON.stringify(r));
  }
});
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false, b.log().slice(0, 1500));
await b.stop(); clean(dir); srv.close(); fs.rmSync(down, { recursive: true, force: true }); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
