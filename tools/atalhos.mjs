// Atalhos com teclas de verdade, a partir de uma página: a lista tem de aparecer dentro da janela, mesmo com endereços compridos.
// Precisa de tela virtual: npm run atalhos
import http from 'node:http'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>P</title><body style="height:3000px"><h1>página</h1>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}/${'x'.repeat(1500)}`;
const b = await launch(process.execPath, () => ['-r', path.join(root, 'tools/revisao-dentro.js'), '--host-resolver-rules=MAP *.officeapps.live.com 127.0.0.1', root, U], { port: 21500, env: { REVISAO: '48700' } });
const main = async (code) => { const r = await (await fetch('http://127.0.0.1:48700', { method: 'POST', body: code })).json(); if (r.e) throw new Error(r.e); return r.v; };
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 15000));
await until(() => ui.ev(`state.url==='${U}'&&!state.loading&&state.tabs[0].title==='P'`), 12000, 'página carregada'); await sleep(1200); // na primeira abertura, a página espera os filtros
const press = (k) => execFileSync('python3', [path.join(root, 'tools/rato.py'), 'm 600 400', 's 80', 'b 1', 's 200', `k ${k}`]);
const seen = (sel) => ui.ev(`(()=>{const e=document.querySelector('${sel}');if(!e)return false;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+Math.min(r.height/2,20);return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&scrollX===0&&e.contains(document.elementFromPoint(x,y))})()`);
for (const [k, name, page, sel] of [['ctrl+h', 'histórico', 'history', '#hlist .line'], ['ctrl+j', 'downloads', 'downloads', '#dlist .empty'], ['ctrl+h', 'histórico de novo', 'history', '#hlist .line'], ['ctrl+shift+o', 'favoritos', 'favorites', '#flist p'], ['ctrl+comma', 'configurações', 'settings', '#sbody .option']]) {
  try { press(k); await until(() => ui.ev(`state.page==='${page}'`), 3000, 'página'); await until(() => seen(sel), 3000, 'aparecer na tela'); check(name, true); } catch (e) { check(name, false, e.message); }
}
const T = async (n, f) => { try { await f(); check(n, true); } catch (e) { check(n, false, e.message); } };
const mouse = (...a) => execFileSync('python3', [path.join(root, 'tools/rato.py'), ...a]);
const go = async (u) => { await ui.ev(`nav.cmd('navigate','${u}')`); await until(() => ui.ev(`state.url==='${u}'&&!state.loading`), 8000, u); await sleep(500); };
const V = `http://127.0.0.1:${srv.address().port}/v`, F = `http://word.officeapps.live.com:${srv.address().port}/v`, at = (u) => `E.webContents.getAllWebContents().find(c=>c.getURL()==='${u}')`;
if (!process.env.NAV_BIN) { // no pacote não dá para olhar por dentro
  await T('Ctrl com a roda muda o zoom', async () => { await go(V); mouse('m 600 400', 's 100', 'cb 4'); await until(() => main(`${at(V)}.getZoomLevel()>0`), 2500, 'aumentar'); mouse('cb 5'); await until(() => main(`${at(V)}.getZoomLevel()===0`), 2500, 'diminuir'); });
  await T('Ctrl+P imprime', async () => { await main(`(()=>{T.print=0;${at(V)}.print=()=>{T.print++}})()`); press('ctrl+p'); await until(() => main('T.print===1'), 2500, 'imprimir'); });
  await T('em editores online (Google Docs, Office), Ctrl+P é da página', async () => { await go(F); await main(`(()=>{T.print=0;${at(F)}.print=()=>{T.print++}})()`); press('ctrl+p'); await sleep(800); if (await main('T.print')) throw new Error('imprimiu'); press('ctrl+t'); await until(() => ui.ev(`!state.url`), 2500, 'Ctrl+T continua do navegador'); });
  await T('Ctrl+PageUp e PageDown trocam de aba', async () => { const id = await ui.ev('state.activeId'); execFileSync('python3', [path.join(root, 'tools/rato.py'), 'k ctrl+Prior']); await until(() => ui.ev(`state.activeId!==${id}`), 2500, 'trocar'); execFileSync('python3', [path.join(root, 'tools/rato.py'), 'k ctrl+Next']); await until(() => ui.ev(`state.activeId===${id}`), 2500, 'voltar'); });
  await T('botão direito na barra de endereço oferece Colar', async () => { await main('T.menu=null'); mouse('m 500 62', 's 100', 'b 1', 's 150', 'b 3'); await until(() => main(`!!T.menu&&T.menu.items.some(i=>i.label==='Colar')`), 2500, 'menu'); });
  await T('Ctrl+N abre outra janela', async () => { press('ctrl+n'); await until(() => main('E.BaseWindow.getAllWindows().length===2'), 3000, 'janela'); });
}
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); srv.close(); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
