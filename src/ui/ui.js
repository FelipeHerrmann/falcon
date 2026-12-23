'use strict';
const $ = (id) => document.getElementById(id);
const address = $('address');
let state = { tabs: [] };
let shownTab = null;
let editing = false;
let shownSites = '';

nav.on('state', (s) => {
  const changedTab = s.activeId !== shownTab;
  shownTab = s.activeId;
  state = s;
  if (changedTab) { editing = false; closeSuggest(); $('find').hidden = true; }
  if (!editing) address.value = s.url;
  $('back').disabled = !s.canBack;
  $('forward').disabled = !s.canForward;
  $('reload').disabled = !s.url;
  $('reload').className = s.loading ? 'busy' : '';
  document.body.classList.toggle('loading-page', s.loading);
  drawAddress(s);
  $('reload').title = s.loading ? 'Parar' : 'Recarregar (Ctrl+R)';
  $('reload').setAttribute('aria-label', s.loading ? 'Parar' : 'Recarregar');

  const shield = $('shield');
  shield.disabled = !s.ready || !s.url;
  shield.className = s.blocking ? '' : 'off';
  shield.hidden = !s.url;
  $('blocked').textContent = !s.blocking ? 'Desligado' : s.blocked ? `${s.blocked} bloqueado${s.blocked > 1 ? 's' : ''}` : '';
  shield.setAttribute('aria-label', !s.ready ? 'Sem bloqueador' : s.blocking ? `${s.blocked} bloqueados` : 'Bloqueio desligado');
  shield.title = s.blocking ? `${s.blocked} bloqueados. Clique para desligar neste site` : 'Bloqueio desligado. Clique para ligar neste site';

  const d = s.download;
  $('download').hidden = !d;
  $('download').className = d?.busy ? 'busy' : '';
  if (d) { $('dname').textContent = d.name; $('dstatus').textContent = d.status; }

  $('start').hidden = !!s.error || !!s.page;
  $('history').hidden = s.page !== 'history';
  if ((changedTab || s.sites !== shownSites) && !s.url && !s.page) { shownSites = s.sites; drawTop(); }
  if (changedTab && s.page === 'history') { $('hsearch').value = ''; drawHistory(); $('hsearch').focus(); }
  $('error').hidden = !s.error;
  if (s.error) { $('errurl').textContent = s.url; $('errdesc').textContent = `${s.error.desc} (${s.error.code})`; }
  drawTabs(s);
});

// Fora de foco, a barra mostra só o site; o endereço completo aparece ao clicar.
function drawAddress(s) {
  const box = $('pretty');
  let u = null;
  try { u = new URL(s.url); } catch { /* aba vazia */ }
  if (!u || !u.host) return box.replaceChildren();
  const parts = [u.host.replace(/^www\./, '')];
  if (u.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) {
    const warn = document.createElement('small'); warn.textContent = 'Não seguro'; parts.unshift(warn);
  }
  box.replaceChildren(...parts);
}
// Em tela cheia o relógio do sistema some; a nova aba mostra um.
function tick() {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  $('today').textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  setTimeout(tick, 60000 - (d % 60000) + 50);
}
tick();
const cross = () => $('findclose').firstElementChild.cloneNode(true);

const nodes = new Map();
function drawTabs(s) {
  const row = $('tabs');
  for (const [id, n] of nodes) if (!s.tabs.some((t) => t.id === id)) { n.el.remove(); nodes.delete(id); }
  s.tabs.forEach((t, i) => {
    let n = nodes.get(t.id);
    if (!n) {
      const el = document.createElement('div');
      const img = document.createElement('img');
      const label = document.createElement('span');
      const close = document.createElement('button');
      el.setAttribute('role', 'tab');
      el.tabIndex = 0;
      img.alt = '';
      img.onerror = () => { img.hidden = true; };
      close.append(cross());
      close.setAttribute('aria-label', 'Fechar aba');
      close.onclick = (e) => { e.stopPropagation(); nav.cmd('closeTab', t.id); };
      el.onclick = () => nav.cmd('activate', t.id);
      el.onkeydown = (e) => { if (e.key === 'Enter' && e.target === el) nav.cmd('activate', t.id); };
      let rest;
      el.onmouseenter = () => { rest = setTimeout(() => { if (el.classList.contains('suspended')) nav.cmd('wakeTab', t.id); }, 120); };
      el.onmouseleave = () => clearTimeout(rest);
      el.onauxclick = (e) => { if (e.button === 1) nav.cmd('closeTab', t.id); };
      el.append(img, label, close);
      n = { el, img, label, icon: null };
      nodes.set(t.id, n);
    }
    if (row.children[i] !== n.el) row.insertBefore(n.el, row.children[i] || null);
    n.el.className = `tab${t.loading ? ' loading' : ''}${t.suspended ? ' suspended' : ''}`;
    n.el.setAttribute('aria-selected', String(t.id === s.activeId));
    n.el.title = t.title + (t.suspended ? ' (suspensa)' : '');
    n.label.textContent = (t.audible ? '♪ ' : '') + t.title;
    if (n.icon !== t.icon) { n.icon = t.icon; n.img.hidden = !t.icon; if (t.icon) n.img.src = t.icon; else n.img.removeAttribute('src'); }
  });
}

$('new').onclick = () => nav.cmd('newTab');
$('back').onclick = () => nav.cmd('back');
$('forward').onclick = () => nav.cmd('forward');
$('reload').onclick = () => nav.cmd(state.loading ? 'stop' : 'reload');
$('retry').onclick = () => nav.cmd('reload');
$('shield').onclick = () => nav.cmd('toggleBlocking');

// ---------- sugestões e autocompletar ----------
let items = [];
let picked = -1;
function icon(src, name = '') {
  const letter = () => { const i = document.createElement('i'); i.textContent = name.slice(0, 1).toUpperCase(); return i; };
  if (!src) return letter();
  const img = document.createElement('img');
  img.alt = ''; img.src = src;
  img.onerror = () => img.replaceWith(letter());
  return img;
}
function row(it) {
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'item'; el.tabIndex = -1;
  const b = document.createElement('b'), small = document.createElement('small');
  b.textContent = it.title || it.url;
  small.textContent = it.kind === 'search' ? 'Pesquisar no Google' : it.title ? it.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '';
  el.append(it.kind === 'search' ? $('lens').content.firstElementChild.cloneNode(true) : icon(it.icon, it.title), b, small);
  return el;
}
function closeSuggest() {
  if ($('suggest').hidden) return;
  $('suggest').hidden = true; items = []; picked = -1;
  nav.cmd('overlay', 0);
}
function pick(i) {
  picked = i;
  [...$('suggest').children].forEach((el, n) => el.setAttribute('aria-selected', String(n === i)));
  if (items[i]) address.value = items[i].url || items[i].title;
}
function open(it) { if (it.kind === 'search') nav.cmd('search', it.title); else nav.cmd('openUrl', it.url); }
address.oninput = async (e) => {
  editing = true; picked = -1;
  const text = address.value;
  const deleting = e.inputType?.startsWith('delete');
  const r = await nav.ask('suggest', text);
  if (!editing || address.value !== text) return; // já digitou outra coisa
  if (r.best && !deleting && address.selectionStart === text.length) {
    const typed = text.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '');
    const rest = r.best.host.slice(typed.length);
    if (rest) { address.value = text + rest; address.setSelectionRange(text.length, text.length + rest.length, 'backward'); }
  }
  items = r.items;
  if (!items.length) return closeSuggest();
  $('suggest').replaceChildren(...items.map((it) => {
    const el = row(it);
    el.setAttribute('role', 'option');
    if (it.url) el.onmouseenter = () => nav.cmd('hint', it.url);
    el.onmousedown = (ev) => { ev.preventDefault(); editing = false; closeSuggest(); open(it); };
    return el;
  }));
  // Destaca o que o Enter vai abrir.
  if (items[0].kind === 'app') $('suggest').children[0].setAttribute('aria-selected', 'true');
  $('suggest').hidden = false;
  nav.cmd('overlay', $('suggest').offsetHeight);
};

function drawTop() {
  nav.ask('top').then((list) => {
    $('top').replaceChildren(...list.map((it) => {
      const el = document.createElement('button');
      const name = document.createElement('span');
      const box = document.createElement('div'), hide = document.createElement('button');
      el.className = 'site'; hide.className = 'hide'; hide.append(cross());
      hide.title = 'Remover daqui'; hide.setAttribute('aria-label', `Remover ${it.title}`);
      hide.onclick = () => nav.cmd('hideSite', it.url);
      name.textContent = it.title; el.title = it.url;
      el.append(icon(it.icon, it.title), name);
      el.onclick = () => nav.cmd('openUrl', it.url + '/');
      el.onmouseenter = () => nav.cmd('hint', it.url + '/');
      box.append(el, hide);
      return box;
    }));
  });
}
async function drawHistory() {
  const list = await nav.ask('history', $('hsearch').value);
  const out = [];
  let day = '';
  for (const it of list) {
    const when = new Date(it.last);
    const d = when.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) { const h = document.createElement('h2'); h.textContent = day = d; out.push(h); }
    const line = document.createElement('div'), open = row(it), time = document.createElement('time'), del = document.createElement('button');
    line.className = 'line'; open.tabIndex = 0;
    time.textContent = when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    open.prepend(time); open.onclick = () => nav.cmd('openUrl', it.url);
    del.append(cross()); del.setAttribute('aria-label', 'Remover do histórico');
    del.onclick = () => { nav.cmd('removeHistory', it.url); drawHistory(); };
    line.append(open, del); out.push(line);
  }
  if (!out.length) { const p = document.createElement('p'); p.textContent = 'Nada por aqui.'; out.push(p); }
  $('hlist').replaceChildren(...out);
}
$('hsearch').oninput = drawHistory;
$('hclear').onclick = () => nav.ask('clearHistory').then(drawHistory);
$('min').onclick = () => nav.cmd('minimize');
$('quit').onclick = () => nav.cmd('quit');
$('menu').onclick = () => nav.cmd('menu');
address.onfocus = () => address.select();
address.onblur = () => { editing = false; closeSuggest(); address.value = state.url || ''; };
address.onkeydown = (e) => {
  if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    pick((picked + (e.key === 'ArrowDown' ? 1 : picked < 0 ? 0 : -1) + items.length) % items.length);
  }
  if (e.key === 'Escape') { editing = false; closeSuggest(); address.value = state.url; address.select(); } };
$('go').onsubmit = (e) => { e.preventDefault(); const text = address.value, it = items[picked]; editing = false; closeSuggest(); if (it) open(it); else nav.cmd('navigate', text); };
nav.on('focus-address', () => { address.focus(); address.select(); });

const findText = $('findtext');
const closeFind = () => { $('find').hidden = true; nav.cmd('closeFind'); };
nav.on('open-find', () => { if (!state.url) return; $('find').hidden = false; $('count').textContent = ''; findText.focus(); findText.select(); });
nav.on('found', (r) => { $('count').textContent = `${r.current}/${r.total}`; });
findText.oninput = () => { if (!findText.value) $('count').textContent = ''; nav.cmd('find', { text: findText.value }); };
findText.onkeydown = (e) => {
  if (e.key === 'Escape') closeFind();
  if (e.key === 'Enter') { e.preventDefault(); nav.cmd('find', { text: findText.value, next: true, forward: !e.shiftKey }); }
};
$('findclose').onclick = closeFind;
$('download').onclick = () => nav.cmd('downloads');
nav.on('login', (q) => {
  $('login').hidden = !q;
  $('luser').value = $('lpass').value = '';
  if (q) { closeSuggest(); $('lhost').textContent = `${q.proxy ? 'O proxy' : 'O site'} ${q.host} pede usuário e senha.${q.safe ? '' : ' A conexão não é segura.'}`; $('luser').focus(); }
  nav.cmd('overlay', q ? $('login').offsetHeight : 0);
});
$('login').onsubmit = (e) => { e.preventDefault(); nav.cmd('login', { user: $('luser').value, password: $('lpass').value }); };
$('lcancel').onclick = () => nav.cmd('login', {});
$('login').onkeydown = (e) => { if (e.key === 'Escape') nav.cmd('login', {}); };
nav.cmd('ready');
