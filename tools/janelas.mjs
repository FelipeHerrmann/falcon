// Abas que viram janelas: arrastar para fora, devolver para outra janela, fechar uma janela só e reabrir todas.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>P${q.url}</title><h1>${q.url}</h1><input id=i>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}`;
const T = async (n, f) => { try { await f(); check(n, true); } catch (e) { check(n, false, e.message); } };
const start = (dir) => launch(process.execPath, () => [root, U + '/1'], { port: 23000, dir });
let b = await start();
const uis = async () => (await b.targets()).filter((t) => t.type === 'page' && t.url.startsWith('file:') && t.url.endsWith('index.html'));
const titles = (ui) => ui.ev('JSON.stringify(state.tabs.map((t) => t.title))');
const pageOf = async (p) => attach(await until(async () => (await b.targets()).find((t) => t.url === U + p), 8000, 'página ' + p));
const firstUi = await until(async () => (await uis())[0], 15000, 'interface'); let ui = await attach(firstUi);
const newUi = async (seen) => attach(await until(async () => (await uis()).find((t) => !seen.includes(t.id)), 6000, 'janela nova'));
await until(() => ui.ev(`state.tabs?.[0]?.title==='P/1'`), 8000, 'primeira página');
await ui.ev(`nav.cmd('newTab')`); await sleep(200); await ui.ev(`nav.cmd('navigate','${U}/2')`);
await until(async () => (await titles(ui)) === '["P/1","P/2"]', 8000, 'duas abas');
const p2 = await pageOf('/2'); await p2.ev(`document.querySelector('#i').value='oi'`);

let ui2;
await T('arrastar a aba para fora abre uma janela com ela', async () => {
  const r = JSON.parse(await ui.ev(`JSON.stringify(document.querySelectorAll('.tab')[1].getBoundingClientRect())`));
  const x = r.x + 40, y = r.y + r.height / 2;
  await ui.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) { await ui.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 10 * i, y: y + 40 * i, button: 'left', buttons: 1 }); await sleep(30); }
  await ui.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + 80, y: y + 320, button: 'left', buttons: 0, clickCount: 1 });
  ui2 = await newUi([firstUi.id]);
  await until(() => ui2.ev('!!state.tabs'), 5000, 'estado da janela nova');
  await until(async () => (await titles(ui2)) === '["P/2"]' && (await titles(ui)) === '["P/1"]', 4000, `abas separadas: ${await titles(ui)} | ${await titles(ui2)}`);
});
await T('a página foi junto, sem recarregar', async () => { if ((await p2.ev(`document.querySelector('#i').value`)) !== 'oi') throw new Error('perdeu o que foi digitado'); });
await T('o X da janela nova fecha só ela', async () => { if (!(await ui2.ev(`document.querySelector('#quit').title==='Fechar esta janela'`))) throw new Error(await ui2.ev(`document.querySelector('#quit').title`)); });
await T('sessão guarda as duas janelas', async () => {
  await sleep(1300); const s = JSON.parse(fs.readFileSync(path.join(b.dir, 'abas.json'), 'utf8'));
  if (s.tabs.length !== 1 || s.more?.length !== 1 || s.more[0].tabs[0].title !== 'P/2') throw new Error(JSON.stringify(s));
});
await T('soltar na faixa da outra janela junta as abas', async () => {
  const [sx, sy] = JSON.parse(await ui.ev('JSON.stringify([screenX, screenY])')); const id = await ui2.ev('state.tabs[0].id');
  await ui2.ev(`nav.cmd('detachTab',{id:${id},x:${sx + 600},y:${sy + 12}})`);
  await until(async () => (await uis()).length === 1, 5000, 'janela de origem fechar');
  await until(async () => (await titles(ui)) === '["P/1","P/2"]', 4000, 'aba de volta: ' + await titles(ui));
  if ((await p2.ev(`document.querySelector('#i').value`)) !== 'oi') throw new Error('perdeu o que foi digitado');
});
await T('sozinha na janela, soltar fora não faz nada', async () => {
  await ui.ev(`nav.cmd('closeTab', state.tabs[1].id)`); await sleep(300);
  const id = await ui.ev('state.tabs[0].id'); await ui.ev(`nav.cmd('detachTab',{id:${id},x:5,y:900})`); await sleep(800);
  if ((await uis()).length !== 1) throw new Error('abriu outra janela');
});
await T('fechar a janela nova deixa o navegador aberto', async () => {
  await ui.ev(`nav.cmd('openTab','${U}/3')`); await until(async () => (await titles(ui)).includes('P/3'), 5000, 'terceira aba');
  const id = await ui.ev('state.tabs[1].id'); await ui.ev(`nav.cmd('detachTab',{id:${id},x:5,y:900})`);
  const other = await newUi([firstUi.id]); await until(async () => (await titles(other)) === '["P/3"]', 5000, 'aba na janela nova');
  await other.ev(`nav.cmd('quit')`);
  await until(async () => (await uis()).length === 1, 5000, 'fechar só uma');
  if (b.proc.exitCode !== null) throw new Error('o navegador fechou');
});
await T('reabre com as janelas de antes', async () => {
  await ui.ev(`nav.cmd('openTab','${U}/4')`); await until(async () => (await titles(ui)).includes('P/4'), 5000, 'quarta aba');
  const id = await ui.ev(`state.tabs.find((t)=>t.title==='P/4').id`); await ui.ev(`nav.cmd('detachTab',{id:${id},x:5,y:900})`);
  await until(async () => (await uis()).length === 2, 5000, 'janela nova'); await sleep(1300);
  await b.stop(); b = await start(b.dir);
  const list = await until(async () => { const l = await uis(); return l.length === 2 && l; }, 15000, 'duas janelas ao reabrir');
  const all = []; for (const t of list) { const u = await attach(t); await until(() => u.ev('!!state.tabs?.length'), 8000); all.push(await titles(u)); }
  if (!all.includes('["P/4"]')) throw new Error(all.join(' | '));
});
await T('clique do meio fecha a aba', async () => {
  ui = await attach((await uis())[0]); await until(() => ui.ev('state.tabs?.length > 0'), 8000); const before = await ui.ev('state.tabs.length'); await ui.ev(`nav.cmd('newTab')`);
  const n = before + 1; await until(async () => (await ui.ev('state.tabs.length')) === n && (await ui.ev('document.querySelectorAll(".tab").length')) === n, 3000, 'nova aba');
  const r = JSON.parse(await ui.ev(`JSON.stringify(document.querySelectorAll('.tab')[${n - 1}].getBoundingClientRect())`));
  for (const type of ['mousePressed', 'mouseReleased']) await ui.send('Input.dispatchMouseEvent', { type, x: r.x + 30, y: r.y + r.height / 2, button: 'middle', buttons: type === 'mousePressed' ? 4 : 0, clickCount: 1 });
  await until(() => ui.ev(`state.tabs.length===${before}`), 3000, 'fechar');
});
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false, b.log().slice(0, 2000));
await b.stop(); clean(b.dir); srv.close(); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
