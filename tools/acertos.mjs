// Contador de páginas preparadas: totais certos, sem endereços no arquivo, guardado ao fechar e zerado a pedido.
import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, typeof x === 'string' ? x : JSON.stringify(x)); };
const env = { NAV_OFF: 'pagina,mira,prebusca', NAV_RAM_LIVRE: '9000000000' }; const open = async (dir) => { const b = await launch(process.execPath, () => [root], { port: 57000, env, dir }); b.ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => b.ui.ev('state.ready&&state.tabs.length>0')); return b; };
const hits = (b) => b.ui.ev(`nav.ask('hits')`); const at = (b, u) => until(() => b.ui.ev(`state.url==='${u}'&&!state.loading`), 15000, u);
let b = await open(); const dir = b.dir;
try {
  check('começa vazio', (await hits(b)).made === 0);
  await b.ui.ev(`nav.cmd('navigate','https://example.com/')`); await at(b, 'https://example.com/'); let h = await hits(b); check('página comum não conta como preparada', h.made === 0 && h.normal === 1, h);
  await b.ui.ev(`nav.cmd('reload')`); await sleep(2500); check('recarregar não conta', (await hits(b)).normal === 1);
  await b.ui.ev(`nav.cmd('hint','https://example.org/')`); await until(async () => (await b.targets()).some((t) => t.url === 'https://example.org/'), 12000, 'preparar'); await sleep(2500);
  await b.ui.ev(`nav.cmd('openUrl','https://example.org/')`); await at(b, 'https://example.org/'); await sleep(500); h = await hits(b); check('preparada e aberta: um acerto, já carregada', h.made === 1 && h.used === 1 && h.ready === 1 && h.normal === 1 && h.kinds.find((k) => k.kind === 'mouse').used === 1, h);
  await b.ui.ev(`nav.cmd('hint','https://www.iana.org/')`); await until(async () => (await b.targets()).some((t) => t.url.startsWith('https://www.iana.org/')), 12000, 'preparar'); await sleep(1500);
  await b.ui.ev(`nav.cmd('openUrl','https://example.com/')`); await at(b, 'https://example.com/'); await sleep(500); h = await hits(b); check('preparada e não aberta: uma sobra', h.made === 2 && h.used === 1 && h.failed === 0 && h.normal === 2, h);
  await b.ui.ev(`nav.cmd('settingsPage')`); await sleep(500); await b.ui.ev(`[...document.querySelectorAll('#snav button')].find((x)=>/Velocidade/.test(x.textContent)).click()`); await until(() => b.ui.ev(`/50% foram abertas/.test(document.getElementById('sbody').textContent)`), 4000, 'tela'); check('aparece nas configurações', true); if (process.env.FOTO) fs.writeFileSync(process.env.FOTO, Buffer.from((await b.ui.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await b.ui.ev(`nav.cmd('quit')`).catch(() => {}); await until(() => b.proc.exitCode !== null || b.proc.signalCode, 8000, 'fechar');
  const text = fs.readFileSync(dir + '/acertos.json', 'utf8'); check('guardado ao fechar, só com números', !/https?|example|iana|\/\//.test(text) && /^\{"\d{4}-\d\d-\d\d":/.test(text), text);
  const old = JSON.parse(text); old['2020-01-01'] = Object.values(old)[0]; old['lixo'] = 'x'; fs.writeFileSync(dir + '/acertos.json', JSON.stringify(old));
  b = await open(dir); h = await hits(b); check('volta ao abrir, sem os dias antigos', h.used === 1 && h.made === 2, h); await b.ui.ev(`nav.ask('clearHits')`); check('zerar', (await hits(b)).made === 0 && fs.readFileSync(dir + '/acertos.json', 'utf8') === '{}');
} catch (e) { check('teste', false, e.message); }
await b.stop(); clean(dir); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
