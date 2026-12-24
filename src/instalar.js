'use strict';
// AppImage: na primeira abertura, oferece instalar o programa numa pasta fixa e criar o atalho no menu.
// Instala descompactado: o AppImage precisa montar e descompactar a imagem a cada abertura, o que leva
// uns 400 ms; da pasta, o Falcon abre na metade do tempo ou menos.
const { app, dialog } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('original-fs'); // o fs do Electron trata .asar como pasta e não consegue apagar a instalação
const os = require('node:os');
const path = require('node:path');

// Outro programa em AppImage que abra um link aqui passa adiante o caminho dele: só vale se o Falcon roda mesmo dessa imagem.
const mount = process.env.APPDIR || '';
const from = mount && process.execPath.startsWith(mount + path.sep) ? process.env.APPIMAGE || '' : '';
const home = os.homedir();
const data = process.env.XDG_DATA_HOME || path.join(home, '.local/share');
const dir = path.join(home, '.local/opt/falcon');
const target = path.join(dir, 'Falcon.AppImage'); // onde as versões até a 1.8 se instalavam
const versionFile = path.join(dir, 'versao.txt');
const folder = path.join(home, '.local/opt/navegador-leve'); // a instalação descompactada
const launcher = path.join(folder, 'navegador-leve');
const sh = (p) => `"${p.replace(/(["\\`$])/g, '\\$1')}"`;
const desktop = path.join(data, 'applications/navegador-leve.desktop');
const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

// 'instalar', 'atualizar' ou '' (nada a fazer).
function pending() {
  if (!from || from === target) return '';
  const entry = read(desktop);
  if (entry && !entry.includes(target) && !entry.includes(launcher)) return ''; // já instalado de outro jeito
  if (!entry || !fs.existsSync(launcher)) return 'instalar';
  return newer(app.getVersion(), read(path.join(folder, 'versao.txt')) || '0') ? 'atualizar' : '';
}
// Abre o AppImage numa pasta: dest/app (o programa), dest/navegador-leve (quem abre) e dest/versao.txt.
async function extract(image, dest, version) {
  await fs.promises.rm(dest, { recursive: true, force: true });
  await fs.promises.mkdir(dest, { recursive: true });
  await new Promise((ok, no) => execFile(image, ['--appimage-extract'], { cwd: dest, maxBuffer: 64e6 }, (e) => (e ? no(new Error('Não foi possível abrir o arquivo do programa')) : ok())));
  await fs.promises.rename(path.join(dest, 'squashfs-root'), path.join(dest, 'app'));
  await fs.promises.access(path.join(dest, 'app/navegador-leve'), fs.constants.X_OK);
  await fs.promises.writeFile(path.join(dest, 'navegador-leve'), `#!/bin/sh
app="$(dirname "$(readlink -f "$0")")/app"
# Em HD (disco que gira), ler o programa inteiro em sequência antes de abrir é mais rápido do que aos pedaços.
dev="/sys/dev/block/$(stat -Lc '%Hd:%Ld' "$app/navegador-leve" 2>/dev/null)"
if [ "$(cat "$dev/queue/rotational" 2>/dev/null || cat "$dev/../queue/rotational" 2>/dev/null)" = 1 ]; then
  na_ram=$(vmtouch "$app/navegador-leve" 2>/dev/null | awk '/Resident Pages/ { gsub("%", "", $NF); print int($NF) }')
  if [ "\${na_ram:-0}" -lt 60 ]; then
    cat "$app/navegador-leve" "$app/resources.pak" "$app/icudtl.dat" "$app"/*.bin "$app"/*.so "$app/locales/pt-BR.pak" "$app/resources/app.asar" >/dev/null 2>&1
  fi
fi
# Sem espaços de usuário, o isolamento das páginas não sobe: o Falcon abre sem ele, mas avisa e pergunta antes (como no AppImage).
# Com a regra do AppArmor do README instalada, o teste daria errado (ele roda outro programa): confia na regra.
if [ ! -e /etc/apparmor.d/falcon ] && ! unshare -Ur true 2>/dev/null; then set -- --no-sandbox "$@"; fi
exec "$app/navegador-leve" "$@"
`, { mode: 0o755 });
  await fs.promises.writeFile(path.join(dest, 'versao.txt'), version);
}
async function install() {
  const disk = await fs.promises.statfs(path.dirname(folder)).catch(() => fs.promises.statfs(home));
  if (disk.bavail * disk.bsize < 700e6) throw new Error('Pouco espaço em disco');
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  const next = folder + '.novo', old = folder + '.antigo';
  await extract(from, next, app.getVersion());
  await fs.promises.rm(old, { recursive: true, force: true });
  if (fs.existsSync(folder)) await fs.promises.rename(folder, old);
  await fs.promises.rename(next, folder);
  fs.promises.rm(old, { recursive: true, force: true }).catch(() => {});
  // Atalhos antigos (painel, área de trabalho) apontam para o AppImage: ele vira um atalho para a pasta.
  if (fs.existsSync(target)) {
    fs.writeFileSync(target + '.novo', `#!/bin/sh\nexec ${sh(launcher)} "$@"\n`, { mode: 0o755 });
    fs.renameSync(target + '.novo', target);
    fs.rmSync(versionFile, { force: true });
  }
  const icons = path.join(data, 'icons/hicolor/scalable/apps');
  fs.mkdirSync(icons, { recursive: true });
  fs.writeFileSync(path.join(icons, 'falcon-navegador.svg'), require('node:fs').readFileSync(path.join(__dirname, 'icon.svg'))); // o ícone está dentro do .asar
  fs.mkdirSync(path.dirname(desktop), { recursive: true });
  fs.writeFileSync(desktop, `[Desktop Entry]
Type=Application
Name=Falcon
Comment=Navegador rápido com bloqueador de anúncios
Exec=${sh(launcher).replace(/\\/g, '\\\\').replace(/%/g, '%%')} %U
Icon=falcon-navegador
Terminal=false
Categories=Network;WebBrowser;
MimeType=x-scheme-handler/http;x-scheme-handler/https;text/html;
Keywords=falcon;web;internet;navegador;browser;
StartupWMClass=navegador-leve
`);
  execFile('update-desktop-database', [path.dirname(desktop)], () => {});
}
async function run(win) {
  try {
    await install();
    dialog.showMessageBox(win, { type: 'info', message: 'Falcon instalado', detail: 'Ele já está no menu de aplicativos. O arquivo baixado pode ser apagado.' });
  } catch (e) { dialog.showMessageBox(win, { type: 'error', message: 'Não foi possível instalar', detail: e.message }); }
}
// Quem instalou o AppImage (até a 1.8) passa para a pasta sozinho, sem perguntar: é o mesmo programa, só abre mais rápido.
let moving = false;
const migrating = () => moving;
async function migrate() {
  if (moving) return;
  moving = true;
  try { await install(); console.error('Falcon passou a abrir da pasta', folder); } catch (e) { console.error('Não deu para passar para a pasta:', e.message); } finally { moving = false; }
}
async function offer(win, prefs, setPref) {
  if (from && from === target) { setTimeout(migrate, 8000); return; }
  const what = pending();
  if (!what || prefs.semInstalar === app.getVersion()) return;
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: [what === 'atualizar' ? 'Atualizar' : 'Instalar', 'Agora não'], defaultId: 0, cancelId: 1,
    message: what === 'atualizar' ? `Atualizar o Falcon para a versão ${app.getVersion()}?` : 'Instalar o Falcon neste computador?',
    detail: 'Copia o programa para a sua pasta pessoal e cria o atalho no menu. Não pede senha.', checkboxLabel: 'Não perguntar de novo nesta versão',
  });
  if (r.response === 0) return run(win);
  if (r.checkboxChecked) setPref('semInstalar', app.getVersion());
}
// Alguns sistemas impedem o isolamento das páginas. Abrir assim mesmo tem de ser escolha da pessoa.
function safeToRun() {
  if (!app.commandLine.hasSwitch('no-sandbox')) return true;
  return dialog.showMessageBoxSync({
    type: 'warning', buttons: ['Sair', 'Abrir sem proteção'], defaultId: 0, cancelId: 0, message: 'Este sistema bloqueia a proteção do navegador',
    detail: 'Sem ela, um site malicioso teria mais facilidade para atingir o computador. O README do projeto explica como liberar.',
  }) === 1;
}
// O AppImage instalado foi trocado por outra versão.
function installedAt(file, version) { if (file === target && fs.existsSync(versionFile)) fs.writeFileSync(versionFile, version); }
module.exports = { image: from, folder, newer, installedAt, extract, migrating, pending, run, offer, safeToRun };
