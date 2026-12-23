'use strict';
// Otimizações. NAV_OFF=cache,aquecer,dns,preconexao,preabrir,mira,pagina,prebusca,vulkan,congelar,filtrohtml,semfiltro,observador,bloqueio,av1 desliga itens para comparar.
const { app } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const off = new Set((process.env.NAV_OFF || '').split(','));
const on = (name) => !off.has(name);

// Cache de páginas em /dev/shm (RAM). Cookies e logins continuam no disco.
function ramCache() {
  if (!on('cache') || process.platform !== 'linux') return;
  try {
    const { bavail, bsize } = fs.statfsSync('/dev/shm');
    if (bavail * bsize < 1.5e9) return;
    const userData = app.getPath('userData');
    const id = crypto.createHash('sha256').update(userData).digest('hex').slice(0, 12);
    const base = `/dev/shm/navegador-leve-${process.getuid()}-${id}`;
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(base);
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw new Error('pasta de cache insegura');
    const profile = path.join(userData, 'Partitions', 'web');
    fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
    for (const name of ['Cache', 'Code Cache']) {
      const target = path.join(base, name);
      const link = path.join(profile, name);
      fs.mkdirSync(target, { recursive: true, mode: 0o700 });
      const cur = fs.lstatSync(link, { throwIfNoEntry: false });
      if (cur?.isSymbolicLink() && fs.readlinkSync(link) === target) continue;
      if (cur) fs.rmSync(link, { recursive: true });
      fs.symlinkSync(target, link);
    }
    app.commandLine.appendSwitch('disk-cache-size', String(512 * 1024 * 1024));
  } catch (e) { console.error('Cache na RAM indisponível:', e.message); }
}

// No Linux, o Chromium só usa a placa para decodificar vídeo (VA-API) com Vulkan ligado.
// Se a parte gráfica falhar, fica desligado nas próximas aberturas.
const gpuFile = () => path.join(app.getPath('userData'), 'sem-vulkan');
function gpu() {
  if (!on('vulkan') || process.platform !== 'linux' || fs.existsSync(gpuFile())) return;
  app.commandLine.appendSwitch('use-angle', 'vulkan');
  app.commandLine.appendSwitch('enable-features', 'Vulkan,DefaultANGLEVulkan,VulkanFromANGLE');
  app.on('child-process-gone', (_e, d) => {
    if (d.type !== 'GPU' || ['clean-exit', 'killed'].includes(d.reason)) return;
    console.error('Falha gráfica; Vulkan desligado na próxima abertura:', d.reason);
    try { fs.writeFileSync(gpuFile(), d.reason); } catch { /* sem disco */ }
  });
}

module.exports = { on, ramCache, gpu };
