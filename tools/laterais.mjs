// Botões laterais do mouse (voltar e avançar), com cliques de verdade. Precisa de tela virtual: xvfb-run -a npm run laterais
import http from 'node:http'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/quadro' ? '<body style="background:#ccc">quadro' : `<title>P${q.url}</title><body style="margin:0;height:90vh"><h1>${q.url}</h1>${q.url === '/3' ? '<iframe src="/quadro" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>' : ''}<script>window.vistos=[];addEventListener('mouseup',e=>vistos.push(e.button))</script>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}`;
const b = await launch(process.execPath, () => [root, U + '/1'], { port: 21000 });
const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 15000, 'interface'));
const at = (p) => until(() => ui.ev(`state.url==='${U + p}'&&!state.loading&&state.tabs[0].title==='P${p}'`), 6000, `chegar em ${p}`);
const mouse = (...a) => execFileSync('python3', [path.join(root, 'tools/rato.py'), ...a]);
const T = async (n, f) => { try { await f(); check(n, true); } catch (e) { check(n, false, `${e.message} (está em ${await ui.ev('state.url').catch(() => '?')})`); } };
const spot = async (y) => { const p = JSON.parse(await ui.ev('JSON.stringify([screenX,screenY,innerWidth,innerHeight])')); return `m ${p[0] + 400} ${p[1] + y}`; };
await at('/1'); for (const p of ['/2', '/3', '/4']) { await ui.ev(`nav.cmd('navigate','${U + p}')`); await at(p); await sleep(400); }
const page = await spot(400), bar = await spot(62);
const press = async (where, n) => { mouse(where, 's 80', `b ${n}`); await sleep(700); };
await T('voltar uma página por clique', async () => { await press(page, 8); await at('/3'); });
await T('voltar com o mouse sobre um quadro', async () => { await press(page, 8); await at('/2'); });
await T('avançar uma página por clique', async () => { await press(page, 9); await at('/3'); });
await T('avançar com o mouse sobre um quadro', async () => { await press(page, 9); await at('/4'); });
await T('voltar com o mouse na barra do navegador', async () => { await press(bar, 8); await at('/3'); });
await T('avançar com o mouse na barra do navegador', async () => { await press(bar, 9); await at('/4'); });
await T('no fim do histórico não faz nada', async () => { await press(page, 9); await at('/4'); });
if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false);
await b.stop(); clean(b.dir); srv.close(); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
