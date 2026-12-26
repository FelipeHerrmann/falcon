'use strict';
// Otimizações. NAV_OFF=cache,aquecer,dns,preconexao,preabrir,mira,pagina,prebusca,vulkan,congelar,filtrohtml,semfiltro,observador,bloqueio,embutidos,pesquisa,av1 desliga itens para comparar.
const { app } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const off = new Set((process.env.NAV_OFF || '').split(','));
const on = (name) => !off.has(name);

// Cache de páginas em /dev/shm (RAM). Cookies e logins continuam no disco.
// O tamanho acompanha o computador (hardware.js): forte 1 GB, médio 512 MB. No modesto, a RAM vale mais
// do que o cache: ele fica no disco, como num navegador comum (o que fica em /dev/shm não volta para o sistema).
function ramCache() {
  if (process.platform !== 'linux') return;
  const profile = path.join(app.getPath('userData'), 'Partitions', 'web');
  const names = ['Cache', 'Code Cache'];
  // Sem cache na RAM: desfaz os atalhos de uma abertura anterior, e o Chromium recria as pastas no disco.
  const toDisk = () => { for (const name of names) { const link = path.join(profile, name); try { if (!fs.lstatSync(link).isSymbolicLink()) continue; const target = fs.readlinkSync(link); if (target.startsWith('/dev/shm/navegador-leve-')) fs.rmSync(target, { recursive: true, force: true }); fs.unlinkSync(link); } catch { /* não existe */ } } };
  const mb = require('./hardware').plan().cacheMb;
  if (!on('cache') || !mb || require('./hardware').free() < 2.5e9) return toDisk(); // o que conta é a RAM livre de verdade
  try {
    const { bavail, bsize } = fs.statfsSync('/dev/shm');
    if (bavail * bsize < mb * 1024 * 1024 * 3) return toDisk(); // precisa de folga: o /dev/shm é dividido com o sistema
    const userData = app.getPath('userData');
    const id = crypto.createHash('sha256').update(userData).digest('hex').slice(0, 12);
    const base = `/dev/shm/navegador-leve-${process.getuid()}-${id}`;
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(base);
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw new Error('pasta de cache insegura');
    fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
    for (const name of names) {
      const target = path.join(base, name);
      const link = path.join(profile, name);
      fs.mkdirSync(target, { recursive: true, mode: 0o700 });
      const cur = fs.lstatSync(link, { throwIfNoEntry: false });
      if (cur?.isSymbolicLink() && fs.readlinkSync(link) === target) continue;
      if (cur) fs.rmSync(link, { recursive: true });
      fs.symlinkSync(target, link);
    }
    app.commandLine.appendSwitch('disk-cache-size', String(mb * 1024 * 1024));
  } catch (e) { console.error('Cache na RAM indisponível:', e.message); toDisk(); }
}

// No Linux, o Chromium só usa a placa para decodificar vídeo (VA-API) com Vulkan ligado. Só liga nos drivers em
// que ele funciona bem (NVIDIA, AMDGPU, Intel recentes); nos outros fica o OpenGL, que é o padrão do Chromium.
// Se a parte gráfica falhar, fica desligado até a próxima versão do Falcon, que tenta de novo.
const gpuFile = () => path.join(app.getPath('userData'), 'sem-vulkan');
function gpu(wanted) {
  if (!wanted || !on('vulkan') || process.platform !== 'linux' || !require('./hardware').load().vulkan) return;
  const failed = (() => { try { return fs.readFileSync(gpuFile(), 'utf8'); } catch { return null; } })();
  if (failed !== null) {
    if (failed.startsWith(app.getVersion() + ' ')) return; // falhou nesta versão
    try { fs.rmSync(gpuFile()); } catch { /* sem disco */ } // versão nova: tenta de novo
  }
  app.commandLine.appendSwitch('use-angle', 'vulkan');
  app.commandLine.appendSwitch('enable-features', 'Vulkan,DefaultANGLEVulkan,VulkanFromANGLE');
  app.on('child-process-gone', (_e, d) => {
    if (d.type !== 'GPU' || ['clean-exit', 'killed'].includes(d.reason)) return;
    console.error('Falha gráfica; Vulkan desligado até a próxima versão:', d.reason);
    try { fs.writeFileSync(gpuFile(), `${app.getVersion()} ${d.reason}`); } catch { /* sem disco */ }
  });
}

const forgetCrash = () => fs.rmSync(gpuFile(), { force: true });
module.exports = { on, ramCache, gpu, forgetCrash };
