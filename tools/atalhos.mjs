// Atalhos com teclas de verdade, a partir de uma página: a lista tem de aparecer dentro da janela, mesmo com endereços compridos.
// Precisa de tela virtual: npm run atalhos
import http from 'node:http'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>P</title><body style="height:3000px"><h1>página</h1>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}/${'x'.repeat(1500)}`;
const b = await launch(process.execPath, () => [root, U], { port: 21500 });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 15000));
await until(() => ui.ev(`state.url==='${U}'&&!state.loading`), 8000); await sleep(1200);
const press = (k) => execFileSync('python3', [path.join(root, 'tools/rato.py'), 'm 600 400', 's 80', 'b 1', 's 200', `k ${k}`]);
const seen = (sel) => ui.ev(`(()=>{const e=document.querySelector('${sel}');if(!e)return false;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+Math.min(r.height/2,20);return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&scrollX===0&&e.contains(document.elementFromPoint(x,y))})()`);
for (const [k, name, page, sel] of [['ctrl+h', 'histórico', 'history', '#hlist .line'], ['ctrl+j', 'downloads', 'downloads', '#dlist .empty'], ['ctrl+h', 'histórico de novo', 'history', '#hlist .line'], ['ctrl+shift+o', 'favoritos', 'favorites', '#flist p'], ['ctrl+comma', 'configurações', 'settings', '#sbody .option']]) {
  try { press(k); await until(() => ui.ev(`state.page==='${page}'`), 3000, 'página'); await until(() => seen(sel), 3000, 'aparecer na tela'); check(name, true); } catch (e) { check(name, false, e.message); }
}
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); srv.close(); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
