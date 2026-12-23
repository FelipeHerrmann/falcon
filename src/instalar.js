'use strict';
// AppImage: na primeira abertura, oferece copiar o programa para uma pasta fixa e criar o atalho no menu.
const { app, dialog } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Outro programa em AppImage que abra um link aqui passa adiante o caminho dele: só vale se o Falcon roda mesmo dessa imagem.
const mount = process.env.APPDIR || '';
const from = mount && process.execPath.startsWith(mount + path.sep) ? process.env.APPIMAGE || '' : '';
const home = os.homedir();
const data = process.env.XDG_DATA_HOME || path.join(home, '.local/share');
const dir = path.join(home, '.local/opt/falcon');
const target = path.join(dir, 'Falcon.AppImage');
const versionFile = path.join(dir, 'versao.txt');
const desktop = path.join(data, 'applications/navegador-leve.desktop');
const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

// 'instalar', 'atualizar' ou '' (nada a fazer).
function pending() {
  if (!from || from === target) return '';
  const entry = read(desktop);
  if (entry && !entry.includes(target)) return ''; // já instalado de outro jeito
  if (!entry || !fs.existsSync(target)) return 'instalar';
  return newer(app.getVersion(), read(versionFile) || '0') ? 'atualizar' : '';
}
async function install() {
  fs.mkdirSync(dir, { recursive: true });
  await fs.promises.copyFile(from, target + '.novo');
  fs.chmodSync(target + '.novo', 0o755);
  fs.renameSync(target + '.novo', target);
  const icons = path.join(data, 'icons/hicolor/scalable/apps');
  fs.mkdirSync(icons, { recursive: true });
  fs.writeFileSync(path.join(icons, 'falcon-navegador.svg'), fs.readFileSync(path.join(__dirname, 'icon.svg')));
  fs.mkdirSync(path.dirname(desktop), { recursive: true });
  fs.writeFileSync(desktop, `[Desktop Entry]
Type=Application
Name=Falcon
Comment=Navegador rápido com bloqueador de anúncios
Exec="${target.replace(/(["\\`$])/g, '\\\\$1').replace(/%/g, '%%')}" %U
Icon=falcon-navegador
Terminal=false
Categories=Network;WebBrowser;
MimeType=x-scheme-handler/http;x-scheme-handler/https;text/html;
Keywords=falcon;web;internet;navegador;browser;
StartupWMClass=navegador-leve
`);
  fs.writeFileSync(versionFile, app.getVersion());
  execFile('update-desktop-database', [path.dirname(desktop)], () => {});
}
async function run(win) {
  try {
    await install();
    dialog.showMessageBox(win, { type: 'info', message: 'Falcon instalado', detail: 'Ele já está no menu de aplicativos. O arquivo baixado pode ser apagado.' });
  } catch (e) { dialog.showMessageBox(win, { type: 'error', message: 'Não foi possível instalar', detail: e.message }); }
}
async function offer(win, prefs, setPref) {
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
function installedAt(file, version) { if (file === target) fs.writeFileSync(versionFile, version); }
module.exports = { image: from, newer, installedAt, pending, run, offer, safeToRun };
