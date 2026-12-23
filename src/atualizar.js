'use strict';
// Atualização: procura a versão mais recente no GitHub, baixa, confere o SHA-256 e troca o programa ao fechar.
const { app, session } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('original-fs'); // o fs do Electron trata .asar como pasta e não consegue apagar
const os = require('node:os');
const path = require('node:path');
const { image, newer, installedAt } = require('./instalar');

const test = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.NAV_ATUALIZAR || '') ? process.env.NAV_ATUALIZAR : ''; // só para testes locais
const LATEST = test ? `${test}/latest` : 'https://api.github.com/repos/FelipeHerrmann/falcon/releases/latest';
const FILES = test ? `${test}/` : 'https://github.com/FelipeHerrmann/falcon/releases/download/';
const MAX = 500e6;

const folder = path.join(os.homedir(), '.local/opt/navegador-leve'); // instalação feita pelo código (npm run instalar)
const kind = image ? 'appimage' : process.execPath.startsWith(folder + path.sep) ? 'pasta' : '';
const place = kind === 'appimage' ? image : folder;
const next = `${place}.novo`, old = `${place}.antigo`, part = `${place}.baixando`;

const state = { status: '', version: '', percent: 0, error: '' };
let found = null, changed = () => {}, restart = false, busy = false;
const set = (patch) => { Object.assign(state, patch); changed(); };
const remove = (p) => fs.promises.rm(p, { recursive: true, force: true });
const get = (url, signal) => session.fromPartition('atualizacao').fetch(url, { credentials: 'omit', headers: { accept: 'application/vnd.github+json' }, signal });

function start(onChange) {
  changed = onChange;
  // Restos de uma troca anterior ou interrompida.
  if (!kind) return;
  for (const p of [next, part]) remove(p).catch(() => {});
  setTimeout(() => remove(old).catch(() => {}), test ? 2000 : 60000); // depois, para não disputar o disco com a abertura
}
// Devolve 'nova', 'atual' ou 'erro'.
async function check() {
  if (!kind || busy || state.status === 'pronta') return state.status === 'pronta' || busy ? 'nova' : 'atual';
  try {
    const res = await get(LATEST, AbortSignal.timeout(15000));
    if (!res.ok) throw new Error(`resposta ${res.status}`);
    const release = await res.json();
    const version = /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1];
    if (!version || release.draft || release.prerelease || !newer(version, app.getVersion())) return 'atual';
    const file = release.assets.find((a) => a.name === `Falcon-${version}-x86_64.AppImage`);
    const hash = /^sha256:([0-9a-f]{64})$/.exec(file?.digest || '')?.[1];
    // Sem o arquivo desta máquina, ou sem como conferir, não há o que oferecer.
    if (!hash || process.arch !== 'x64' || !file.browser_download_url.startsWith(FILES) || !(file.size > 0 && file.size < MAX)) return 'atual';
    found = { url: file.browser_download_url, size: file.size, hash, version };
    set({ status: 'nova', version, error: '' });
    return 'nova';
  } catch (e) { console.error('Atualização:', e.message); return 'erro'; }
}
async function download() {
  if (!found || busy || state.status === 'pronta') return;
  busy = true;
  set({ status: 'baixando', percent: 0, error: '' });
  try {
    const dir = path.dirname(place);
    await fs.promises.access(dir, fs.constants.W_OK).catch(() => { throw new Error('Sem permissão para trocar o programa nesta pasta'); });
    const disk = await fs.promises.statfs(dir);
    if (disk.bavail * disk.bsize < found.size * (kind === 'pasta' ? 5 : 1.5)) throw new Error('Pouco espaço em disco');
    const stop = new AbortController();
    let idle = setTimeout(() => stop.abort(), 60000);
    const res = await get(found.url, stop.signal);
    if (!res.ok) throw new Error(`O download falhou (${res.status})`);
    const hash = createHash('sha256'), out = await fs.promises.open(part, 'w', 0o755);
    let size = 0;
    try {
      for await (const chunk of res.body) {
        clearTimeout(idle); idle = setTimeout(() => stop.abort(), 60000); // desiste se a rede parar
        size += chunk.length;
        if (size > found.size) throw new Error('Arquivo diferente do esperado');
        hash.update(chunk); await out.write(chunk);
        const percent = Math.floor((size / found.size) * 100);
        if (percent !== state.percent) set({ percent });
      }
    } finally { clearTimeout(idle); await out.sync().catch(() => {}); await out.close(); }
    if (size !== found.size || hash.digest('hex') !== found.hash) throw new Error('O arquivo baixado não confere');
    await remove(next);
    if (kind === 'appimage') await fs.promises.rename(part, next); else await unpack();
    set({ status: 'pronta' });
  } catch (e) {
    await Promise.all([remove(part), remove(next)]).catch(() => {});
    set({ status: 'erro', error: e.name === 'AbortError' ? 'A conexão parou' : e.message });
  } finally { busy = false; }
}
// Instalação em pasta: abre o AppImage e mantém o mesmo caminho do atalho.
async function unpack() {
  await fs.promises.mkdir(next);
  await new Promise((ok, no) => execFile(part, ['--appimage-extract'], { cwd: next, maxBuffer: 64e6 }, (e) => (e ? no(new Error('Não foi possível abrir o arquivo baixado')) : ok())));
  await fs.promises.rename(path.join(next, 'squashfs-root'), path.join(next, 'app'));
  await fs.promises.access(path.join(next, 'app/navegador-leve'), fs.constants.X_OK);
  await fs.promises.writeFile(path.join(next, 'navegador-leve'), `#!/bin/sh
# Em HD, ler o programa inteiro em sequência antes de abrir é mais rápido do que aos pedaços.
app="$(dirname "$(readlink -f "$0")")/app"
na_ram=$(vmtouch "$app/navegador-leve" 2>/dev/null | awk '/Resident Pages/ { gsub("%", "", $NF); print int($NF) }')
if [ "\${na_ram:-0}" -lt 60 ]; then
  cat "$app/navegador-leve" "$app/resources.pak" "$app/icudtl.dat" "$app"/*.bin "$app"/*.so "$app/locales/pt-BR.pak" "$app/resources/app.asar" >/dev/null 2>&1
fi
exec "$app/navegador-leve" "$@"
`, { mode: 0o755 });
  await remove(part);
}
// Chamado quando o navegador está saindo. O AppImage é trocado na hora (o que está aberto continua válido).
// A pasta só pode ser trocada depois que ele sair por completo, então um script espera, troca e, se pedido, abre de novo.
const SCRIPT = `pid=$1 place=$2 next=$3 old=$4 open=$5
n=0; while kill -0 "$pid" 2>/dev/null; do n=$((n+1)); [ $n -gt 600 ] && exit 1; sleep 0.1; done
if [ -n "$next" ]; then
  sleep 0.3; rm -rf "$old"
  mv -T "$place" "$old" && { mv -T "$next" "$place" || mv -T "$old" "$place"; }
fi
[ -n "$open" ] && exec "$open"`;
function finish() {
  if (state.status !== 'pronta') return;
  const isFolder = kind === 'pasta';
  if (!isFolder) {
    try { fs.renameSync(next, place); installedAt(place, state.version); } catch (e) { console.error('Atualização:', e.message); }
    if (!restart) return;
  }
  const env = { ...process.env, NAV_CONTINUAR: '1' };
  for (const name of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']) delete env[name];
  const open = !restart ? '' : isFolder ? path.join(place, 'navegador-leve') : place;
  spawn('sh', ['-c', SCRIPT, 'falcon', String(process.pid), place, isFolder ? next : '', old, open], { detached: true, stdio: 'ignore', env, cwd: os.homedir() }).unref();
}
module.exports = { kind, state, start, check, download, finish, setRestart: (on) => { restart = on; } };
