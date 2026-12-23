// Compara flags do V8. Uso: flags.mjs js|wasm   (RODADAS=n, CONFIGS="nome=flags;nome=flags")
import path from 'node:path'; import fs from 'node:fs'; import { launch, attach, until, clean } from '../tools/cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const what = process.argv[2] || 'js'; const R = Number(process.env.RODADAS) || 2;
const defs = { js: 'padrao=;turbolev=--turbolev;sempre-sparkplug=--always-sparkplug;jovem16=--min-semi-space-size=16;maglev-cedo=--invocation-count-for-maglev=200;feedback-direto=--no-lazy-feedback-allocation',
  wasm: 'padrao=;otimiza-cedo=--wasm-tiering-budget=3000000;sem-lazy=--no-wasm-lazy-compilation' };
const configs = (process.env.CONFIGS || defs[what]).split(';').map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; });
const url = what === 'js' ? 'https://browserbench.org/Speedometer3.1/?startAutomatically=true&iterationCount=4'
  : 'https://browserbench.org/JetStream3.0/?startAutomatically=true&test=' + (process.env.TESTES || 'richards-wasm,tsf-wasm,argon2-wasm,zlib-wasm,sqlite3-wasm');
const read = what === 'js' ? `(()=>{const v=parseFloat(document.querySelector('#result-number')?.textContent);return v>0?v:null})()`
  : `(()=>{const e=document.querySelector('#result-summary .score');const v=parseFloat(e?.textContent);return v>0&&/Score|again|Geometric/i.test(document.querySelector('#result-summary').innerText)?v:null})()`;
const pss = (dir) => fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).reduce((a, p) => { try { return fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes(dir) ? a + +/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))[1] / 1024 : a; } catch { return a; } }, 0);
const res = {};
for (let i = 0; i < R; i++) for (let j = 0; j < configs.length; j++) {
  const [name, flags] = configs[(i % 2 ? configs.length - 1 - j : j)]; const t = Date.now();
  const b = await launch(process.execPath, () => [...(flags ? ['--js-flags=' + flags] : []), root, url], { port: 14000 });
  try {
    const p = await attach(await until(async () => (await b.targets()).find((x) => x.url.includes('browserbench')), 20000, 'aba'));
    const v = await until(() => p.ev(read), 90000, 'resultado'); (res[name] ??= []).push(v);
    if (process.env.DETALHE) console.log((await p.ev(`document.querySelector('#result-summary')?.innerText`))); console.log(i + 1, name, v, 'RAM', Math.round(pss(b.dir)), 'MB', Math.round((Date.now() - t) / 1000) + ' s');
  } catch (e) { console.log(i + 1, name, 'falhou', e.message); }
  await b.stop(); clean(b.dir);
}
const med = (v) => { v = [...v].sort((a, b) => a - b); return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; };
for (const n in res) console.log('MEDIANA', n, med(res[n]).toFixed(2), 'de', res[n].join(' / '));
process.exit(0);
