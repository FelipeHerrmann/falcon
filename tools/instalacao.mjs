// Quem instalou o AppImage (até a 1.8) passa sozinho para a pasta descompactada, que abre mais rápido.
// Uso: NOVA=dist/Falcon-x-x86_64.AppImage npm run instalacao
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FALHOU', n, x); };
const NOVA = path.resolve(process.env.NOVA || ''); if (!fs.existsSync(NOVA)) { console.log('Defina NOVA com o AppImage a testar'); process.exit(1); }
const version = /Falcon-([\d.]+)-/.exec(NOVA)?.[1];
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-')), opt = path.join(home, '.local/opt'), apps = path.join(home, '.local/share/applications');
const image = path.join(opt, 'falcon/Falcon.AppImage'), folder = path.join(opt, 'navegador-leve'), desktop = path.join(apps, 'navegador-leve.desktop');
fs.mkdirSync(path.dirname(image), { recursive: true }); fs.mkdirSync(apps, { recursive: true });
fs.copyFileSync(NOVA, image); fs.chmodSync(image, 0o755); fs.writeFileSync(path.join(opt, 'falcon/versao.txt'), '1.8.0');
fs.writeFileSync(desktop, `[Desktop Entry]\nType=Application\nName=Falcon\nExec="${image}" %U\n`);
const env = { HOME: home, NAV_JANELA: '' }; delete process.env.XDG_DATA_HOME;
const open = async (bin, dir) => { const t0 = Date.now(); const b = await launch(bin, () => ['https://example.com/'], { port: 26000, dir, env }); const ui = await attach(await until(async () => (await b.targets()).find((t) => t.url.startsWith('file:')), 30000, 'abrir')); await until(() => ui.ev('state.tabs?.length > 0'), 15000, 'abas'); return { b, ui, ms: Date.now() - t0 }; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
let x = await open(image, dir);
console.log('     pelo AppImage:', x.ms, 'ms');
await until(() => fs.existsSync(path.join(folder, 'versao.txt')) && fs.readFileSync(desktop, 'utf8').includes(folder), 60000, 'passar para a pasta').catch((e) => check('passou para a pasta', false, e.message));
await sleep(1000);
check('pasta com o programa e a versão', fs.existsSync(path.join(folder, 'app/navegador-leve')) && fs.readFileSync(path.join(folder, 'versao.txt'), 'utf8') === version);
check('atalho do menu abre a pasta', fs.readFileSync(desktop, 'utf8').includes(`Exec="${path.join(folder, 'navegador-leve')}" %U`), fs.readFileSync(desktop, 'utf8').split('\n').find((l) => l.startsWith('Exec')));
check('o AppImage antigo vira atalho para a pasta', fs.readFileSync(image, 'utf8', { flag: 'r' }).startsWith('#!/bin/sh') && fs.statSync(image).size < 1000);
check('sem resto da troca', !fs.existsSync(folder + '.novo') && !fs.existsSync(folder + '.antigo'));
await x.b.stop();
for (const [name, bin] of [['pelo atalho antigo', image], ['pela pasta', path.join(folder, 'navegador-leve')]]) {
  const times = []; let exe = '', updates = false;
  for (let i = 0; i < 3; i++) { x = await open(bin, dir); times.push(x.ms); exe = fs.readlinkSync(`/proc/${x.b.proc.pid}/exe`); updates = (await x.ui.ev(`nav.ask('settings')`)).canUpdate; await sleep(500); await x.b.stop(); }
  check(`${name}: roda da pasta e se atualiza`, exe === path.join(folder, 'app/navegador-leve') && updates, `${exe} | ${times.sort((a, b) => a - b).join(' / ')} ms`);
}
clean(dir); fs.rmSync(home, { recursive: true, force: true }); console.log(bad ? bad + ' falha(s)' : 'tudo certo'); process.exit(bad ? 1 : 0);
