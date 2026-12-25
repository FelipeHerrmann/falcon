'use strict';
// Conta quantas páginas preparadas antes do clique foram usadas. Só números, por dia, e só neste computador:
// nenhum endereço, título ou horário é guardado.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const KEEP = 30; // dias
// O que levou a preparar a página: links em destaque, endereço digitado, pesquisa ou mouse.
const KINDS = ['pagina', 'digitar', 'pesquisa', 'mouse'];
// prontas: usada já carregada; carregando: usada antes de terminar; sobras: ninguém abriu; falhas: não deu para usar.
const RESULTS = ['prontas', 'carregando', 'sobras', 'falhas'];
const file = () => path.join(app.getPath('userData'), 'acertos.json');
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);
const blank = () => ({ normais: 0, ...Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(RESULTS.map((r) => [r, 0]))])) });

let days = null; // 'AAAA-MM-DD' → contagem
function load() {
  if (days) return days;
  days = {};
  try {
    for (const [day, d] of Object.entries(JSON.parse(fs.readFileSync(file(), 'utf8')))) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
      const clean = blank();
      clean.normais = count(d?.normais);
      for (const k of KINDS) for (const r of RESULTS) clean[k][r] = count(d?.[k]?.[r]);
      days[day] = clean;
    }
  } catch { /* primeira vez */ }
  return days;
}
const name = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function today() { return (load()[name(Date.now())] ??= blank()); }

function prune() {
  const first = name(Date.now() - (KEEP - 1) * 86400000);
  for (const day of Object.keys(load())) if (day < first) delete days[day];
}
let timer = null;
function save() {
  clearTimeout(timer); timer = null;
  if (!days) return;
  prune();
  try { fs.writeFileSync(file() + '.tmp', JSON.stringify(days), { mode: 0o600 }); fs.renameSync(file() + '.tmp', file()); } catch (e) { console.error('Contador de acertos:', e.message); }
}
const later = () => { timer ??= setTimeout(save, 10000); };

function page(kind, result) { if (KINDS.includes(kind) && RESULTS.includes(result)) { today()[kind][result]++; later(); } }
// Página aberta do jeito comum, sem estar preparada.
function normal() { today().normais++; later(); }
function clear() { days = {}; save(); }
// Soma dos últimos 30 dias.
function summary() {
  const sum = blank();
  prune();
  for (const d of Object.values(load())) {
    sum.normais += d.normais;
    for (const k of KINDS) for (const r of RESULTS) sum[k][r] += d[k][r];
  }
  const add = (list, k) => list.reduce((n, r) => n + sum[k][r], 0);
  const kinds = KINDS.map((k) => ({ kind: k, made: add(RESULTS, k), used: add(['prontas', 'carregando'], k), ready: sum[k].prontas, failed: sum[k].falhas }));
  const total = (f) => kinds.reduce((n, k) => n + k[f], 0);
  return { normal: sum.normais, made: total('made'), used: total('used'), ready: total('ready'), failed: total('failed'), kinds };
}
module.exports = { page, normal, clear, save, summary };
