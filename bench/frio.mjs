// Abertura com o disco frio (como logo após ligar o PC). ANTES = comando que roda junto, para testar leitura antecipada.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process'; import { launch, attach, until, sleep, clean } from '../tools/cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const dist = path.join(root, 'node_modules/electron/dist'); const copy = fs.mkdtempSync(path.join(root, '.frio-')); execFileSync('cp', ['-a', dist, path.join(copy, 'dist')]); execFileSync('sync');
const bin = path.join(copy, 'dist/electron'); const dir = fs.mkdtempSync(path.join(root, '.perfil-'));
const go = async (mode) => { if (mode !== 'quente') execFileSync('vmtouch', ['-qe', copy, path.join(root, 'src'), path.join(root, 'node_modules/@ghostery'), path.join(root, 'node_modules/tldts-experimental'), dir]);
  if (mode === 'antecipada') spawn('cat', [bin, path.join(copy, 'dist/resources.pak'), path.join(copy, 'dist/icudtl.dat')], { stdio: 'ignore' });
  const all = ['electron', 'resources.pak', 'icudtl.dat', 'libffmpeg.so', 'v8_context_snapshot.bin', 'snapshot_blob.bin', 'chrome_100_percent.pak', 'locales/pt-BR.pak', 'libEGL.so', 'libGLESv2.so'].map((f) => path.join(copy, 'dist', f)).filter((f) => fs.existsSync(f)); const t0 = Date.now();
  if (mode === 'ler antes') execFileSync('sh', ['-c', 'cat "$@" >/dev/null', 'x', ...all]);
  if (mode === 'metade') { execFileSync('sh', ['-c', 'head -c 120000000 "$1" >/dev/null; cat "$@" >/dev/null &', 'x', ...all]); }
  if (mode === 'na RAM') execFileSync('vmtouch', ['-qtf', copy]);
  const b = await launch(bin, () => [root], { port: 11000, dir }); const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 60000)); await until(() => ui.ev(`document.querySelectorAll('.tab').length>0`), 60000); const t = Date.now() - t0; await sleep(700); await b.stop(); return t; };
const res = {}; await go('quente'); await sleep(1500);
for (let i = 0; i < (Number(process.env.RODADAS) || 3); i++) for (const m of (process.env.MODOS || 'frio,antecipada,ler antes,na RAM,quente').split(',')) (res[m] ??= []).push(await go(m));
clean(dir); fs.rmSync(copy, { recursive: true, force: true }); for (const m in res) console.log(m.padEnd(12), res[m].sort((a, b) => a - b).join(' / '), 'ms'); process.exit(0);
