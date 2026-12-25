'use strict';
// Leitura do computador: na primeira abertura (e quando a máquina muda), o Falcon descobre o que tem
// à disposição e escolhe um perfil. Forte: usa a sobra sem dó. Modesto: gasta só com o que está na tela.
// Tudo vem de arquivos do sistema, sem rodar programas: leva cerca de 1 ms.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const GB = 1024 ** 3;

// Limite de memória do grupo do processo (contêiner, Flatpak, systemd): vale mais que a RAM da placa.
function cgroupDir() {
  const line = read('/proc/self/cgroup').split('\n').find((l) => l.startsWith('0::'));
  return line ? path.join('/sys/fs/cgroup', line.slice(3)) : '';
}
const cg = process.platform === 'linux' ? cgroupDir() : '';
function cgroupLimit() {
  // O limite pode estar num grupo acima do nosso: vale o menor do caminho.
  let dir = cg, min = Infinity;
  while (dir && dir.startsWith('/sys/fs/cgroup') && dir !== '/sys/fs/cgroup') {
    const v = Number(read(path.join(dir, 'memory.max')));
    if (Number.isFinite(v) && v > 0 && v < min) min = v;
    dir = path.dirname(dir);
  }
  return min;
}
function cgroupUsed() { return Number(read(path.join(cg, 'memory.current'))) || 0; }

const VENDORS = { '0x10de': 'NVIDIA', '0x1002': 'AMD', '0x8086': 'Intel' };
function gpus() {
  const out = [];
  try {
    for (const card of fs.readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
      const dev = path.join('/sys/class/drm', card, 'device');
      let driver = '';
      try { driver = path.basename(fs.readlinkSync(path.join(dev, 'driver'))); } catch { /* sem driver */ }
      out.push({ vendor: VENDORS[read(path.join(dev, 'vendor'))] || 'outra', driver, boot: read(path.join(dev, 'boot_vga')) === '1' });
    }
  } catch { /* sem /sys */ }
  return out;
}
function hasBattery() {
  try { return fs.readdirSync('/sys/class/power_supply').some((n) => read(`/sys/class/power_supply/${n}/type`) === 'Battery' && read(`/sys/class/power_supply/${n}/scope`) !== 'Device'); } catch { return false; }
}
// Disco onde ficam os dados: HD (que gira) ou SSD.
function rotational(dir) {
  try {
    const { dev } = fs.statSync(dir);
    // O endereço é um atalho: a pasta de cima (o disco da partição) só vale depois de segui-lo.
    const base = fs.realpathSync(`/sys/dev/block/${(dev >> 8) & 0xfff}:${(dev & 0xff) | ((dev >> 12) & 0xfff00)}`);
    const v = read(path.join(base, 'queue/rotational')) || read(path.join(base, '../queue/rotational'));
    return v === '1';
  } catch { return false; }
}

// Drivers em que o Vulkan do Chromium funciona bem (e libera o vídeo pela placa). Nos outros, OpenGL.
const VULKAN_OK = new Set(['nvidia', 'amdgpu', 'i915', 'xe']);

function detect() {
  const cores = os.availableParallelism?.() || os.cpus().length;
  const ram = Math.min(os.totalmem(), cgroupLimit());
  const mhz = Math.round(Number(read('/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq')) / 1000) || os.cpus()[0]?.speed || 0;
  const cards = gpus();
  const hw = {
    cpu: (os.cpus()[0]?.model || '').replace(/\s+/g, ' ').replace(/ (\d+-Core|with Radeon.*|Processor)$/i, '').trim(),
    cores, mhz, ram, gpus: cards, battery: hasBattery(), hdd: rotational(app.getPath('userData')),
    vulkan: cards.some((g) => VULKAN_OK.has(g.driver)), session: process.env.XDG_SESSION_TYPE || '',
  };
  // Perfil: forte com folga de processador e memória; modesto quando qualquer um dos dois aperta.
  hw.tier = cores >= 8 && ram >= 12 * GB ? 'forte' : cores <= 4 || ram < 6 * GB ? 'modesto' : 'medio';
  return hw;
}

const file = () => path.join(app.getPath('userData'), 'hardware.json');
const fingerprint = (h) => [h.cpu, h.cores, Math.round(h.ram / GB), h.gpus.map((g) => g.driver).join('+'), h.battery].join('|');
let hw = null;
let isNew = false; // primeira abertura nesta máquina (ou a máquina mudou)
function load() {
  if (hw) return hw;
  const now = detect();
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* primeira vez */ }
  if (saved?.fingerprint === fingerprint(now)) hw = { ...now, since: saved.since };
  else {
    isNew = true;
    hw = { ...now, since: Date.now() };
    try { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify({ fingerprint: fingerprint(now), ...hw }, null, 1)); } catch { /* sem disco */ }
  }
  // Para testes: NAV_PERFIL=forte|medio|modesto força o perfil.
  if (['forte', 'medio', 'modesto'].includes(process.env.NAV_PERFIL)) hw.tier = process.env.NAV_PERFIL;
  return hw;
}
// Memória livre de verdade: a do sistema, mas sem passar do limite do grupo do processo.
function free() {
  const sys = Number(process.env.NAV_RAM_LIVRE) || os.freemem(); // a variável é só para testes
  const limit = cgroupLimit();
  return Number.isFinite(limit) ? Math.max(0, Math.min(sys, limit - cgroupUsed())) : sys;
}

// O que cada perfil pode gastar. Os números em bytes valem para a memória livre no momento.
const TIERS = {
  forte: { likely: 8, likelyCap: 30, keep: 6, keepMin: 15, freezeMs: 60000, cacheMb: 1024 },
  medio: { likely: 3, likelyCap: 12, keep: 3, keepMin: 10, freezeMs: 60000, cacheMb: 512 },
  modesto: { likely: 1, likelyCap: 6, keep: 1, keepMin: 3, suspendX: 0.5, freezeMs: 30000, cacheMb: 0 },
};
const plan = () => TIERS[load().tier];

function summary() {
  const h = load();
  const gpu = h.gpus.filter((g) => g.driver).map((g) => g.vendor).filter((v, i, a) => a.indexOf(v) === i).join(' + ') || 'sem placa reconhecida';
  return { tier: h.tier, text: `${h.cores} núcleos, ${Math.round(h.ram / GB)} GB de RAM, ${gpu}${h.hdd ? ', HD' : ''}${h.battery ? ', bateria' : ''}`, cpu: h.cpu, isNew };
}

module.exports = { load, free, plan, summary, rotational, GB };
