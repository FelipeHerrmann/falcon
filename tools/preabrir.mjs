// Digita o começo de um site frequente e mede do Enter até a página aparecer e carregar.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { execFileSync } from 'node:child_process';
import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const shot = process.env.CAPTURA;
for (const off of shot ? [''] : ['', 'preabrir', 'preabrir', '', '', 'preabrir', 'preabrir', '']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-')); let b = await launch(process.execPath, () => [root], { port: 9343, dir });
  await until(() => fs.readdirSync(dir).some((f) => f.endsWith('.bin')), 20000, 'filtros'); await sleep(500); await b.stop();
  const db = new DatabaseSync(path.join(dir, 'historico.db')); const add = db.prepare('INSERT INTO urls VALUES (?,?,?,?,?,?,?,?)');
  for (const [o, h, t, n] of [['https://www.uol.com.br', 'uol.com.br', 'UOL', 12], ['https://www.youtube.com', 'youtube.com', 'YouTube', 9], ['https://github.com', 'github.com', 'GitHub', 4]]) add.run(o + '/', o, h, t, o + '/favicon.ico', n, 2, Date.now()); db.close();
  b = await launch(process.execPath, () => [root], { port: 9343, dir, env: { NAV_OFF: off } });
  const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`)); await sleep(2200);
  const snap = (n) => execFileSync('python3', [shot + '/shot.py', `${shot}/${n}.png`]);
  if (shot) snap('nova');
  await ui.ev('address.focus()'); await ui.send('Input.insertText', { text: 'uo' }); await sleep(1500);
  const ja = (await b.targets()).some((t) => t.url.includes('uol.com.br') && t.type !== 'iframe');
  const t0 = await ui.ev(`(document.getElementById('go').requestSubmit(),Date.now())`);
  const p = await attach(await until(async () => (await b.targets()).find((t) => t.url.includes('uol.com.br'))));
  p.ev(`new Promise(r=>{const g=()=>performance.getEntriesByName('first-contentful-paint')[0]?requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__q=Date.now()-${t0};r()})):setTimeout(g,5);g()})`).catch(()=>{}); await sleep(300);
  const r = await until(() => p.ev(`(()=>{const n=performance.getEntriesByType('navigation')[0],f=performance.getEntriesByName('first-contentful-paint')[0];if(!n.loadEventEnd||!f)return null;const o=performance.timeOrigin-${t0};return{aparece:Math.round(Math.max(0,o+f.startTime,window.__q||0)),carrega:Math.round(Math.max(0,o+n.loadEventEnd))}})()`), 15000);
  console.log(off ? 'sem pré-abrir' : 'com pré-abrir', ja ? '(página já pronta)' : '(página nova)', JSON.stringify(r));
  if (shot) { await sleep(1500); await ui.ev('address.focus();address.select()'); await ui.send('Input.insertText', { text: 'you' }); await sleep(700); snap('sugestoes'); await ui.ev(`nav.cmd('openHistory')`); await sleep(600); snap('historico'); }
  await b.stop(); clean(dir);
}
process.exit(0);
