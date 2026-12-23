// Codec, quadros perdidos e uso de CPU num vídeo do YouTube.
import fs from 'node:fs'; import path from 'node:path'; import { launch, attach, until, sleep, clean } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '..'); const vid = process.argv[2] || 'aqz-KE-bpKQ';
const cpu = (pid) => { const kids = new Map(), t = new Map(); for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) try { const s = fs.readFileSync(`/proc/${p}/stat`, 'utf8'); const f = s.slice(s.lastIndexOf(')') + 2).split(' '); kids.set(f[1], [...(kids.get(f[1]) || []), p]); t.set(p, +f[11] + +f[12]); } catch {} const w = (p) => (t.get(p) || 0) + (kids.get(p) || []).reduce((a, c) => a + w(c), 0); return w(String(pid)); };
for (const video of ['', 'av1']) {
  const b = await launch(process.execPath, () => [root, '--autoplay-policy=no-user-gesture-required', `https://www.youtube.com/watch?v=${vid}`], { port: 9336, env: { NAV_VIDEO: video } });
  try {
    const p = await attach(await until(async () => (await b.targets()).find((t) => t.url.includes('youtube.com/watch'))));
    await until(() => p.ev(`(()=>{const v=document.querySelector('video');if(v?.paused)v.play();const m=document.getElementById('movie_player');m?.setPlaybackQualityRange?.('hd1080','hd1080');return v?.currentTime>1})()`), 15000, 'vídeo');
    await sleep(5000); const c = cpu(b.proc.pid); await sleep(8000); const used = (cpu(b.proc.pid) - c) / 8;
    console.log(video || 'padrão', JSON.stringify(await p.ev(`(()=>{const m=document.getElementById('movie_player'),s=m.getStatsForNerds(),q=document.querySelector('video').getVideoPlaybackQuality();return{codec:s.codecs,res:s.resolution,perdidos:q.droppedVideoFrames+'/'+q.totalVideoFrames,anuncio:m.classList.contains('ad-showing')}})()`)), `CPU ${used.toFixed(0)}% de um núcleo`);
  } catch (e) { console.log(video, 'falhou:', e.message, b.log().slice(-400)); }
  await b.stop(); clean(b.dir);
}
process.exit(0);
