'use strict';
// Favoritos: uma lista em ordem, gravada em favoritos.json.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

function openFavorites() {
  const file = path.join(app.getPath('userData'), 'favoritos.json');
  const isWeb = (u) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8')).filter((f) => f && isWeb(f.url)).map(({ url, title, icon }) => ({ url, title: String(title || ''), icon: String(icon || '') }));
  } catch (e) {
    // Arquivo estragado: guarda uma cópia em vez de gravar por cima dela.
    if (e.code !== 'ENOENT') try { fs.copyFileSync(file, `${file}.estragado`); } catch { /* sem cópia */ }
  }
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(list, null, 1), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); } catch (e) { console.error('Favoritos:', e.message); } };
  const at = (url) => list.findIndex((f) => f.url === url);
  return {
    all: () => list,
    has: (url) => at(url) >= 0,
    add({ url, title, icon }) { if (isWeb(url) && at(url) < 0 && list.length < 5000) { list.push({ url, title: String(title || '').slice(0, 200), icon: icon || '' }); save(); } },
    remove(url) { const i = at(url); if (i >= 0) { list.splice(i, 1); save(); } },
    edit(url, title, to) {
      const i = at(url);
      const next = /^[a-z]+:/i.test(to) ? to : `https://${to}`;
      if (i < 0 || !isWeb(next)) return false;
      const href = new URL(next).href;
      if (href !== url && at(href) >= 0) return false;
      list[i] = { url: href, title: String(title).trim().slice(0, 200), icon: new URL(href).host === new URL(url).host ? list[i].icon : '' };
      save();
      return true;
    },
    // Coloca um favorito no lugar de outro.
    move(url, target) { const i = at(url), j = at(target); if (i < 0 || j < 0 || i === j) return; const [f] = list.splice(i, 1); list.splice(j, 0, f); save(); },
    match(text, max) { const t = text.toLowerCase(); return list.filter((f) => f.title.toLowerCase().includes(t) || f.url.toLowerCase().includes(t)).slice(0, max); },
  };
}
module.exports = { openFavorites };
