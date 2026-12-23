// Velocidade bruta do motor (Speedometer 3.1), sem influência do bloqueador.
import path from 'node:path'; import { launch, attach, until, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const n = process.env.ITERACOES || 3;
const url = `https://browserbench.org/Speedometer3.1/?startAutomatically=true&iterationCount=${n}`;
for (const k of (process.env.ORDEM || 'chrome,nosso').split(',')) {
  const b = k === 'nosso' ? await launch(process.execPath, () => [root, url], { port: 9341 })
    : await launch('google-chrome', (d) => [`--user-data-dir=${d}`, '--no-first-run', '--no-default-browser-check', '--start-maximized', url], { port: 9342 });
  try {
    const p = await attach(await until(async () => (await b.targets()).find((t) => t.type === 'page' && t.url.includes('browserbench') || t.url.includes('Speedometer3.1')), 20000, 'aba'));
    const v = await until(() => p.ev(`(()=>{const e=document.querySelector('#result-number');return e&&parseFloat(e.textContent)?e.textContent+' ±'+(document.querySelector('#confidence-number')?.textContent||'')+' janela '+innerWidth+'x'+innerHeight:null})()`), 100000, 'resultado');
    console.log(k, v);
  } catch (e) { console.log(k, 'falhou', e.message); }
  await b.stop(); clean(b.dir);
}
process.exit(0);
