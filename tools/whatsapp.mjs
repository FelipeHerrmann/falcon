// WhatsApp Web abre com uma única página, digitando o nome ou vindo do Google.
import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
for (const mode of ['digitar', 80, 300, 2000]) {
  const b = await launch(process.execPath, () => [root, 'https://example.com/'], { port: 36000 }); const name = mode === 'digitar' ? 'digitar "whats"' : `Google, ${mode} ms de mouse`;
  try {
    const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')))); await until(() => ui.ev(`address.value.includes('example.com')`)); await sleep(1500);
    if (mode === 'digitar') { await ui.ev('address.focus();address.select()'); for (const c of 'whats') { await ui.send('Input.insertText', { text: c }); await sleep(100); } await ui.ev(`document.getElementById('go').requestSubmit()`); }
    else {
      await ui.ev(`nav.cmd('navigate','https://www.google.com/search?q=whatsapp+web')`); const g = await attach(await until(async () => (await b.targets()).find((t) => t.url.includes('google.com/search')))); await sleep(3500);
      const q = await g.ev(`(()=>{for(const a of document.querySelectorAll('a[href]')){const h=a.querySelector('h3');if(!h||!/web\\.whatsapp\\.com/.test(a.innerText)||!/web/i.test(h.innerText))continue;a.scrollIntoView({block:'center',behavior:'instant'});const r=h.getBoundingClientRect();return{x:r.x+20,y:r.y+8}}return null})()`);
      if (!q) { console.log('pulado', name, '(o Google não mostrou o resultado)'); await b.stop(); clean(b.dir); continue; }
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) { g.send('Input.dispatchMouseEvent', { type, x: q.x, y: q.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }).catch(() => {}); await sleep(type === 'mouseMoved' ? mode : 30); }
    }
    const pages = async () => (await b.targets()).filter((t) => !/iframe|worker/.test(t.type) && t.url.includes('web.whatsapp.com'));
    const p = await attach(await until(async () => (await pages())[0], 15000, 'abrir')); await until(() => p.ev(`!!document.querySelector('canvas')`), 20000, 'QR code'); await sleep(1500);
    const n = (await pages()).length; check(name, n === 1 && await p.ev(`!!document.querySelector('canvas')&&!/outra janela/.test(document.body.innerText)`), n + ' página(s)');
  } catch (e) { check(name, false, e.message); }
  await b.stop(); clean(b.dir);
}
console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
