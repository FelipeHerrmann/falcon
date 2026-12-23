// Pré-busca de links e "escurecer todos os sites".
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const log = []; const srv = http.createServer((q, r) => { log.push(q.url + (q.headers['sec-purpose'] ? ' [pré-busca]' : '')); r.setHeader('content-type', 'text/html');
  r.end('<title>e</title><body style="margin:0;background:#fff">' + ['/pagina', '/logout', '/x?acao=1', '/minha-conta/sair'].map((u) => `<a href="${u}" style="display:block;height:60px">${u}</a>`).join('')); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/`;
const dir = fs.mkdtempSync('/tmp/nav-'); fs.writeFileSync(path.join(dir, 'preferencias.json'), '{"theme":"dark","forceDark":true}');
const b = await launch(process.execPath, () => [root, url], { port: 9348, dir }); const p = await attach(await until(async () => (await b.targets()).find((t) => t.url === url))); await sleep(800);
for (const y of [30, 90, 150, 210]) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 50, y }); await sleep(500); }
console.log('pedidos:', log.filter((x) => !x.includes('favicon')).join(', '));
const { data } = await p.send('Page.captureScreenshot', { format: 'png', clip: { x: 600, y: 20, width: 1, height: 1, scale: 1 } });
const rgb = await p.ev(`(async()=>{const i=new Image();i.src='data:image/png;base64,${data}';await i.decode();const c=document.createElement('canvas').getContext('2d');c.drawImage(i,0,0);return [...c.getImageData(0,0,1,1).data].slice(0,3).join()})()`);
console.log('fundo branco virou rgb', rgb); await b.stop(); clean(dir); process.exit(0);
