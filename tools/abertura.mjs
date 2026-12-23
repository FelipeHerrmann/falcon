// O que o Falcon abre ao iniciar: de onde parou, nova guia, uma página, um conjunto; e um link de outro programa.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-')); const A = 'https://example.com/', B = 'https://example.org/', C = 'https://example.net/';
const run = async (args, f) => { const b = await launch(process.execPath, () => [root, ...args], { port: 41000, dir }); try { const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev('state.tabs.length>0')); await sleep(900); await f(ui); await sleep(1300); } catch (e) { check('execução', false, e.message); } await b.stop(); if (/ERRO DO PROGRAMA/.test(b.log())) check('sem erros internos', false); };
const titles = (ui) => ui.ev(`nav.ask('openNow')`); const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const choose = (ui, v) => ui.ev(`(()=>{const m=document.querySelector('[aria-label="Começar com"]');m.value='${v}';m.onchange()})()`); const settings = async (ui) => { await ui.ev(`nav.cmd('settingsPage')`); await until(() => ui.ev(`!!document.querySelector('[aria-label="Começar com"]')`), 4000, 'configurações'); };
await run([A, B], async (ui) => { check('começa com dois sites', same(await titles(ui), [A, B])); });
await run([], async (ui) => { check('de onde parei (padrão)', same(await titles(ui), [A, B])); await settings(ui); await choose(ui, 'nova'); });
await run([], async (ui) => {
  check('nova guia', (await titles(ui)).length === 0 && await ui.ev(`state.tabs.length===1&&!state.url`)); await settings(ui); await choose(ui, 'pagina');
  await ui.ev(`(()=>{const i=document.querySelector('[aria-label="Página inicial"]');i.value='example.net';i.dispatchEvent(new Event('input'))})()`); await until(() => ui.ev(`/Salvo/.test(document.getElementById('startbox').textContent)`), 3000, 'salvar');
});
await run([], async (ui) => {
  check('página específica', same(await titles(ui), [C]) && await ui.ev(`state.url==='${C}'`)); await settings(ui); await choose(ui, 'conjunto');
  await ui.ev(`(()=>{const i=document.querySelector('[aria-label="Abas do conjunto"]');i.value='example.org\\nisto não é site\\nexample.com';i.dispatchEvent(new Event('input'))})()`); await until(() => ui.ev(`/isto não é site/.test(document.querySelector('#startbox small').textContent)`), 3000, 'aviso'); check('avisa o que não é endereço', true);
});
await run([], async (ui) => { check('conjunto de abas', same(await titles(ui), [B, A]) && await ui.ev(`state.url==='${B}'`)); });
await run([C], async (ui) => { check('link de outro programa abre só ele', same(await titles(ui), [C])); });
clean(dir); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
