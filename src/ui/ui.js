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
  $('reload').disabled = !s.url;
  $('reload').className = s.loading ? 'busy' : '';
  document.body.classList.toggle('loading-page', s.loading);
  drawAddress(s);
  $('reload').title = s.loading ? 'Parar' : 'Recarregar (Ctrl+R)';
  $('reload').setAttribute('aria-label', s.loading ? 'Parar' : 'Recarregar');

  const shield = $('shield');
  shield.className = s.blocking ? '' : 'off';
  shield.hidden = !s.url || !s.showShield;
  $('blocked').textContent = s.blocked ? `${s.blocked} bloqueado${s.blocked > 1 ? 's' : ''}` : '';
  shield.setAttribute('aria-label', !s.ready ? 'Bloqueador carregando' : `${s.blocked} bloqueados`);
  shield.title = !s.ready ? 'Bloqueador carregando' : `${s.blocked} anúncios e rastreadores bloqueados nesta página`;

  const d = s.download;
  $('download').hidden = !d;
  $('download').className = d?.busy ? 'busy' : '';
  if (d) { $('dname').textContent = d.name; $('dstatus').textContent = d.status; }

  Object.assign(document.body.dataset, { color: s.color, font: s.font, clock: s.clock, favs: !!s.favs, low: s.barSize < 70, large: s.large });
  $('max').title = s.large ? 'Restaurar' : 'Maximizar'; $('max').setAttribute('aria-label', $('max').title);
  if (!sliding) document.body.style.setProperty('--size', `${s.barSize}px`);
  if (changedTab) preview = false;
  if (!preview && !picking) paint(s.custom, s.accent);
  const up = s.update, busy = up.status === 'baixando';
  $('update').hidden = !up.status;
  $('update').disabled = busy;
  $('update').textContent = busy ? `Baixando ${up.percent}%` : up.status === 'pronta' ? 'Reiniciar para atualizar' : up.status === 'erro' ? 'Tentar atualizar de novo' : `Atualizar para ${up.version}`;
  $('update').title = up.error || (up.status === 'pronta' ? 'Suas abas voltam. Se preferir, a troca acontece quando você fechar o Falcon' : `Falcon ${up.version} disponível`);
  $('star').hidden = !s.url || !!s.error;
  $('star').className = s.starred ? 'on' : '';
  $('star').title = s.starred ? 'Remover dos favoritos (Ctrl+D)' : 'Adicionar aos favoritos (Ctrl+D)';
  $('star').setAttribute('aria-label', $('star').title);
  $('star').setAttribute('aria-pressed', String(s.starred));
  drawFavBar(s.favs);
  $('favorites').hidden = s.page !== 'favorites';
  if (changedTab && s.page === 'favorites') { $('fsearch').value = ''; drawFavorites(); $('fsearch').focus(); }
  $('settings').hidden = s.page !== 'settings';
  if (s.page === 'settings' && (changedTab || $('settings').childElementCount === 0)) drawSettings();
  $('start').hidden = !!s.error || !!s.page;
  $('history').hidden = s.page !== 'history';
  $('downloads').hidden = s.page !== 'downloads';
  if (s.page === 'downloads') { if (changedTab) { $('dsearch').value = ''; drawDownloads(); $('dsearch').focus(); } else laterDownloads(); }
  if ((changedTab || s.sites !== shownSites) && !s.url && !s.page) { shownSites = s.sites; drawTop(); }
  if (changedTab && s.page === 'history') { $('hsearch').value = ''; hq.host = ''; drawHistory(); $('hsearch').focus(); }
  $('error').hidden = !s.error;
  if (s.error) { $('errurl').textContent = s.url; $('errdesc').textContent = `${s.error.desc} (${s.error.code})`; }
  drawTabs(s);
  // Com mais de uma janela, o X fecha só esta.
  const bye = s.many ? 'Fechar esta janela' : 'Fechar o navegador';
  if ($('quit').title !== bye) { $('quit').title = bye; $('quit').setAttribute('aria-label', bye); }
});

// ---------- cores ----------
let preview = false; // editando um tema: mostra as cores antes de salvar
let sliding = false;
let picking = 0; // arrastando a cor do destaque: grava só quando parar
const isDark = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128; };
function paint(custom, accent) {
  const mix = (n) => `color-mix(in oklab, ${custom.text} ${n}%, ${custom.bg})`;
  const own = custom ? { '--bg': custom.bg, '--strip': custom.strip, '--text': custom.text, '--accent': custom.accent, '--field': mix(8), '--hover': mix(16), '--line': mix(12), '--dim': mix(64) }
    : { '--bg': '', '--strip': '', '--text': '', '--accent': accent || '', '--field': '', '--hover': '', '--line': '', '--dim': '' };
  for (const [name, value] of Object.entries(own)) if (value) document.body.style.setProperty(name, value); else document.body.style.removeProperty(name);
  document.body.style.colorScheme = custom ? (isDark(custom.bg) ? 'dark' : 'light') : '';
}
// Cor em uso, como #rrggbb, qualquer que seja a forma escrita no CSS.
function current(name) {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('i'); probe.style.color = `var(${name})`; document.body.append(probe);
  c.fillStyle = getComputedStyle(probe).color; probe.remove(); c.fillRect(0, 0, 1, 1);
  return '#' + [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('');
}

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
  const two = (n) => String(n).padStart(2, '0');
  $('hh').textContent = two(d.getHours()); $('mm').textContent = two(d.getMinutes());
  $('weekday').textContent = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  $('date').textContent = d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  $('hand-h').setAttribute('transform', `rotate(${(d.getHours() % 12) * 30 + d.getMinutes() / 2} 100 100)`);
  $('hand-m').setAttribute('transform', `rotate(${d.getMinutes() * 6} 100 100)`);
  setTimeout(tick, 60000 - (d % 60000) + 50);
}
for (let i = 0; i < 12; i++) {
  const m = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  m.setAttribute('d', i % 3 ? 'M100 10v5' : 'M100 10v12'); m.setAttribute('transform', `rotate(${i * 30} 100 100)`); $('marks').append(m);
}
tick();
const cross = () => $('findclose').firstElementChild.cloneNode(true);

// Age ao apertar, sem esperar soltar. O clique fica só para teclado e leitores de tela.
function press(node, run) {
  node.onpointerdown = (e) => { if (e.button === 0 && !node.disabled) run(e); };
  node.onclick = (e) => { if (e.detail === 0) run(e); };
}
let draggedTab = null;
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
      press(close, (e) => { e.stopPropagation(); nav.cmd('closeTab', t.id); });
      press(el, () => {
        for (const other of nodes.values()) other.el.setAttribute('aria-selected', String(other.el === el)); // marca já, sem esperar a resposta
        nav.cmd('activate', t.id);
      });
      // Arrastar muda a ordem: a aba acompanha o mouse e troca com a vizinha ao passar do meio dela.
      el.addEventListener('pointerdown', (e) => { if (e.button === 0 && !e.target.closest('button')) { el.setPointerCapture(e.pointerId); draggedTab = { id: t.id, x: e.clientX, on: false }; } });
      el.onpointermove = (e) => {
        if (draggedTab?.id !== t.id) return;
        // Longe da faixa (acima, abaixo ou fora da janela): soltar ali tira a aba para outra janela.
        const strip = $('tabrow').getBoundingClientRect();
        draggedTab.out = e.clientY < strip.top - 30 || e.clientY > strip.bottom + 40 || e.clientX < -20 || e.clientX > innerWidth + 20;
        el.classList.toggle('tearing', draggedTab.out);
        if (draggedTab.out || (!draggedTab.on && Math.abs(e.clientX - draggedTab.x) < 6)) return;
        draggedTab.on = true;
        for (const [id, other] of nodes) {
          if (id === t.id) continue;
          const r = other.el.getBoundingClientRect(), mine = el.getBoundingClientRect(), mid = r.left + r.width / 2;
          if ((r.left > mine.left && e.clientX > mid) || (r.left < mine.left && e.clientX < mid)) { if (draggedTab.to !== id + ' ' + r.left) { draggedTab.to = id + ' ' + r.left; nav.cmd('moveTab', { id: t.id, target: id }); } break; }
        }
      };
      el.onpointerup = (e) => {
        if (draggedTab?.id === t.id && draggedTab.out) nav.cmd('detachTab', { id: t.id, x: e.screenX, y: e.screenY });
        draggedTab = null; el.classList.remove('tearing');
      };
      el.onlostpointercapture = () => { draggedTab = null; el.classList.remove('tearing'); };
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

press($('new'), () => nav.cmd('newTab'));
press($('back'), () => nav.cmd('back'));
press($('reload'), () => nav.cmd(state.loading ? 'stop' : 'reload'));
$('retry').onclick = () => nav.cmd('reload');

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
// Apontada com o mouse ou com as setas: já começa a abrir.
const ahead = (it) => (it.kind === 'search' ? nav.cmd('hintSearch', it.title) : nav.cmd('hint', it.url));
function pick(i) {
  picked = i;
  [...$('suggest').children].forEach((el, n) => el.setAttribute('aria-selected', String(n === i)));
  if (items[i]) { address.value = items[i].url || items[i].title; ahead(items[i]); }
}
function open(it) { if (it.kind === 'search') nav.cmd('search', it.title); else nav.cmd('openUrl', it.url); }
let completed = null; // completado com um site que ainda não conhecemos: guarda o endereço certo
function fill(text, host) {
  const typed = text.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '');
  if (!typed || !host.startsWith(typed) || host === typed) return false;
  const rest = host.slice(typed.length);
  address.value = text + rest;
  address.setSelectionRange(text.length, text.length + rest.length, 'backward');
  return true;
}
function drawSuggest() {
  $('suggest').replaceChildren(...items.map((it) => {
    const el = row(it);
    el.setAttribute('role', 'option');
    el.onmouseenter = () => ahead(it);
    el.onmousedown = (ev) => { ev.preventDefault(); editing = false; closeSuggest(); open(it); };
    return el;
  }));
  // Destaca o que o Enter vai abrir.
  if (items[0].kind === 'app') $('suggest').children[0].setAttribute('aria-selected', 'true');
  $('suggest').hidden = false;
  nav.cmd('overlay', $('suggest').offsetHeight);
}
let typing = 0;
address.oninput = async (e) => {
  editing = true; picked = -1; completed = null;
  const turn = ++typing, text = address.value;
  const deleting = e.inputType?.startsWith('delete');
  const r = await nav.ask('suggest', text);
  if (!editing || turn !== typing) return; // já digitou outra coisa
  const atEnd = () => !deleting && address.selectionStart === text.length;
  const filled = r.best && atEnd() && fill(text, r.best.host);
  items = r.items;
  if (!items.length) return closeSuggest();
  drawSuggest();
  if (!r.more) return;
  await new Promise((go) => setTimeout(go, 90));
  if (turn !== typing) return;
  const g = await nav.ask('previsoes', text);
  if (!editing || turn !== typing || picked >= 0) return; // já está escolhendo com as setas
  const site = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const sites = g.sites.filter((n) => !items.some((it) => it.url && site(it.url) === site(n.url)));
  const at = items.findIndex((it) => it.kind === 'search');
  items = [...items.slice(0, at), ...sites, items[at], ...g.searches].slice(0, 9);
  if (!r.best && !filled && items[0].kind !== 'app' && address.value === text && atEnd()) {
    const hit = g.sites.find((it) => new URL(it.url).pathname === '/' && fill(text, it.host));
    if (hit) completed = { text: address.value, url: hit.url };
  }
  drawSuggest();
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
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
// ---------- histórico ----------
const hq = { view: 'paginas', period: 'tudo', host: '' };
const chosen = new Set();
let hrun = 0;
function drawPicked() { $('hpicked').hidden = !chosen.size; $('hpicked').textContent = `Apagar ${chosen.size} selecionada${chosen.size > 1 ? 's' : ''}`; }
// "Hoje", "Ontem" ou o dia por extenso (com o ano, se não for este).
function dayLabel(t) {
  const d = new Date(t), today = new Date().setHours(0, 0, 0, 0), ago = Math.round((today - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  const name = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
  return ago === 0 ? `Hoje · ${name}` : ago === 1 ? `Ontem · ${name}` : name[0].toUpperCase() + name.slice(1);
}
// Um dia da lista: o título e um cartão com as linhas.
const dayGroup = (label) => { const box = el('div', { className: 'card' }); return { box, group: el('div', { className: 'group' }, el('h2', { textContent: label }), box) }; };
async function drawHistory(more = false) {
  const run = ++hrun, box = $('hlist');
  if (more !== true) { chosen.clear(); drawPicked(); }
  for (const [id, key] of [['hview', 'view'], ['hperiod', 'period']]) for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset.v === hq[key]));
  $('hhost').hidden = !hq.host; $('hhost').textContent = `Só ${hq.host}  ×`;
  const skip = more === true ? box.querySelectorAll('.line').length : 0;
  const list = await nav.ask('history', { ...hq, text: $('hsearch').value, skip });
  if (run !== hrun) return;
  const out = [];
  // Continuando a lista: o último dia já mostrado recebe as linhas que forem dele.
  let day = skip ? box.querySelector('.group:last-of-type h2')?.textContent : '', cardBox = skip ? box.querySelector('.group:last-of-type .card') : null;
  if (hq.view === 'sites' && list.length && !skip) { const g = dayGroup(`${list.length}${list.length === 200 ? '+' : ''} site${list.length > 1 ? 's' : ''}`); cardBox = g.box; out.push(g.group); }
  for (const it of list) {
    const when = new Date(it.last);
    const del = el('button', { className: 'x' }, cross());
    if (hq.view === 'sites') {
      const open = row({ title: it.host, url: '', icon: it.icon });
      open.tabIndex = 0; open.lastChild.textContent = `${it.visits} visita${it.visits > 1 ? 's' : ''} em ${it.pages} página${it.pages > 1 ? 's' : ''} · ${when.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}`;
      open.onclick = () => { hq.host = it.host; hq.view = 'paginas'; $('hsearch').value = ''; drawHistory(); };
      del.setAttribute('aria-label', `Apagar o histórico de ${it.host}`); del.title = 'Apagar o histórico deste site';
      del.onclick = () => nav.ask('removeSite', it.host).then(() => drawHistory());
      cardBox.append(el('div', { className: 'line' }, open, del));
      continue;
    }
    const d = dayLabel(it.last);
    if (d !== day) { const g = dayGroup(day = d); cardBox = g.box; out.push(g.group); }
    const open = row(it), check = el('input', { type: 'checkbox' });
    check.setAttribute('aria-label', `Selecionar ${it.title || it.url}`);
    check.onchange = () => { if (check.checked) chosen.add(it.url); else chosen.delete(it.url); drawPicked(); };
    open.tabIndex = 0; open.onclick = () => nav.cmd('openUrl', it.url); open.title = it.url;
    open.prepend(el('time', { textContent: when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }));
    const line = el('div', { className: 'line' }, check, open, del);
    del.setAttribute('aria-label', 'Remover do histórico'); del.title = 'Remover do histórico';
    del.onclick = () => { nav.cmd('removeHistory', it.url); chosen.delete(it.url); drawPicked(); const card = line.parentElement; line.remove(); if (!card.childElementCount) card.parentElement.remove(); };
    cardBox.append(line);
  }
  if (!out.length && !skip) out.push(el('p', { className: 'empty', textContent: $('hsearch').value ? 'Nada encontrado com essa busca.' : 'Nada por aqui.' }));
  if (list.length === 200) out.push(el('button', { id: 'hmore', textContent: 'Mostrar mais', onclick: () => drawHistory(true) }));
  if (skip) { $('hmore')?.remove(); box.append(...out); } else { box.replaceChildren(...out); box.scrollTop = 0; }
}
for (const [id, key] of [['hview', 'view'], ['hperiod', 'period']]) $(id).onclick = (e) => { const v = e.target.dataset.v; if (v) { hq[key] = v; if (v === 'sites') hq.host = ''; drawHistory(); } };
$('hhost').onclick = () => { hq.host = ''; drawHistory(); };
$('hpicked').onclick = () => { nav.cmd('removeHistory', [...chosen]); drawHistory(); };
$('hsearch').oninput = () => drawHistory();
$('hclear').onclick = () => nav.ask('clearHistory').then(() => drawHistory());

// ---------- downloads ----------
const bytes = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b >= 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const dnodes = new Map(); let dkeys = null, drun = 0, dtimer = 0;
// Enquanto algo baixa, o estado chega várias vezes por segundo: a lista se atualiza no máximo 3 vezes.
function laterDownloads() { if (!dtimer) dtimer = setTimeout(() => { dtimer = 0; drawDownloads(); }, 330); }
function dline(d) {
  const name = el('b'), note = el('small'), fill = el('i'), bar = el('div', { className: 'bar' }, fill), acts = el('div', { className: 'acts' });
  const info = el('div', { className: 'info' }, name, note, bar), icon = el('span', { className: 'ficon' }, glyph('arquivo'));
  const line = el('div', { className: 'dl' }, icon, info, acts);
  const n = { line, name, note, bar, fill, acts, key: '' };
  name.onclick = () => nav.cmd('downloadAct', { id: d.id, act: n.d.state === 'completed' && n.d.exists && !n.d.runs ? 'open' : 'show' });
  dnodes.set(d.id, n);
  return n;
}
function dupdate(n, d) {
  n.d = d;
  const live = ['progressing', 'paused', 'stalled'].includes(d.state), host = hostOf(d.url);
  n.name.textContent = d.name; n.name.title = `${d.dir}/${d.name}`;
  n.line.className = `dl ${d.state}${d.state === 'completed' && !d.exists ? ' gone' : ''}`;
  const of = d.total ? ` de ${bytes(d.total)}` : '', left = d.speed && d.total ? Math.max(1, Math.round((d.total - d.received) / d.speed)) : 0;
  n.note.textContent = {
    progressing: `${bytes(d.received)}${of}${d.speed ? ` · ${bytes(d.speed)}/s` : ''}${left ? ` · falta${left > 1 ? 'm' : ''} ${left < 60 ? left + ' s' : Math.round(left / 60) + ' min'}` : ''}`,
    paused: `Pausado · ${bytes(d.received)}${of}`, stalled: `A conexão caiu · ${bytes(d.received)}${of}`,
    completed: `${bytes(d.total)}${host ? ' · ' + host : ''}${d.exists ? '' : ' · o arquivo foi apagado ou movido'}`,
    cancelled: `Cancelado${host ? ' · ' + host : ''}`, interrupted: `Não terminou${host ? ' · ' + host : ''}`,
  }[d.state] || d.state;
  n.bar.hidden = !live; n.fill.style.width = d.total ? `${Math.min(100, (d.received / d.total) * 100)}%` : '30%';
  // Botões só mudam quando o estado muda (redesenhar a cada atualização perderia o clique).
  const key = `${d.state} ${d.exists}`;
  if (key === n.key) return;
  n.key = key;
  const act = (text, what, cls = '') => { const b = el('button', { textContent: text, className: cls, onclick: () => nav.cmd('downloadAct', { id: d.id, act: what }) }); return b; };
  const x = () => { const b = el('button', { className: 'x', title: 'Tirar da lista', onclick: () => nav.cmd('downloadAct', { id: d.id, act: 'remove' }) }, cross()); b.setAttribute('aria-label', 'Tirar da lista'); return b; };
  n.acts.replaceChildren(...{
    progressing: [act('Pausar', 'pause'), act('Cancelar', 'cancel')],
    paused: [act('Continuar', 'resume'), act('Cancelar', 'cancel')], stalled: [act('Continuar', 'resume'), act('Cancelar', 'cancel')],
    completed: d.exists ? [...(d.runs ? [] : [act('Abrir', 'open')]), act('Mostrar na pasta', 'show'), x()] : [act('Baixar de novo', 'retry'), x()],
  }[d.state] || [act('Baixar de novo', 'retry'), x()]);
}
async function drawDownloads() {
  const run = ++drun, box = $('dlist');
  const q = $('dsearch').value.trim().toLowerCase();
  const list = (await nav.ask('downloadList')).filter((d) => !q || d.name.toLowerCase().includes(q) || d.url.toLowerCase().includes(q));
  if (run !== drun) return;
  $('dclear').disabled = !list.some((d) => !['progressing', 'paused', 'stalled'].includes(d.state));
  // Mesmos itens na mesma ordem: só atualiza o texto e a barra de progresso.
  const keys = list.map((d) => d.id + dayLabel(d.at)).join(',');
  if (keys === dkeys) { for (const d of list) dupdate(dnodes.get(d.id), d); return; }
  dkeys = keys;
  for (const id of [...dnodes.keys()]) if (!list.some((d) => d.id === id)) dnodes.delete(id);
  const out = []; let day = '', cardBox = null;
  for (const d of list) {
    const label = dayLabel(d.at);
    if (label !== day) { const g = dayGroup(day = label); cardBox = g.box; out.push(g.group); }
    const n = dnodes.get(d.id) || dline(d);
    dupdate(n, d); cardBox.append(n.line);
  }
  if (!out.length) out.push(el('p', { className: 'empty', textContent: q ? 'Nada encontrado com essa busca.' : 'Nenhum download ainda. O que você baixar aparece aqui.' }));
  box.replaceChildren(...out);
}
$('dsearch').oninput = () => { dkeys = ''; drawDownloads(); };
$('dfolder').onclick = () => nav.cmd('downloadFolder');
$('dclear').onclick = () => nav.cmd('clearDownloads');

// ---------- favoritos ----------
const favName = (f) => f.title || f.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
// Arrastar um favorito sobre outro troca a ordem.
let dragged = '';
function draggable(node, url, done) {
  node.draggable = true;
  node.ondragstart = (e) => { dragged = url; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', url); };
  node.ondragover = (e) => { if (dragged && dragged !== url) { e.preventDefault(); node.classList.add('dropping'); } };
  node.ondragleave = () => node.classList.remove('dropping');
  node.ondrop = (e) => { e.preventDefault(); node.classList.remove('dropping'); if (dragged) nav.cmd('moveFavorite', { url: dragged, target: url }); dragged = ''; done?.(); };
  node.ondragend = () => { dragged = ''; };
}
let shownFavs = '';
function drawFavBar(list) {
  $('favbar').hidden = !list;
  const key = JSON.stringify(list);
  if (key === shownFavs) return;
  shownFavs = key;
  $('favbar').replaceChildren(...(list || []).map((f) => {
    const b = el('button', { title: `${favName(f)}\n${f.url}` }, icon(f.icon, favName(f)), el('span', { textContent: favName(f) }));
    b.onclick = (e) => nav.cmd(e.ctrlKey ? 'openTab' : 'openUrl', f.url);
    b.onauxclick = (e) => { if (e.button === 1) nav.cmd('openTab', f.url); };
    b.oncontextmenu = (e) => { e.preventDefault(); nav.cmd('favoriteMenu', f.url); };
    b.onmouseenter = () => nav.cmd('hint', f.url);
    draggable(b, f.url);
    return b;
  }));
}
$('favbar').onwheel = (e) => { $('favbar').scrollLeft += e.deltaY || e.deltaX; };
$('update').onclick = () => nav.cmd('update');
press($('star'), () => nav.cmd('star'));
async function drawFavorites() {
  const text = $('fsearch').value, list = await nav.ask('favorites', text);
  if (text !== $('fsearch').value) return;
  $('flist').replaceChildren(...list.map((f) => {
    const open = row({ ...f, title: favName(f) }), line = el('div', { className: 'line' });
    open.tabIndex = 0; open.onclick = () => nav.cmd('openUrl', f.url);
    const edit = el('button', { className: 'act', textContent: 'Editar', onclick: () => {
      const name = el('input', { value: f.title, placeholder: 'Nome' }), to = el('input', { value: f.url, placeholder: 'Endereço', spellcheck: false });
      name.setAttribute('aria-label', 'Nome'); to.setAttribute('aria-label', 'Endereço');
      const form = el('form', {}, name, to, el('button', { textContent: 'Salvar' }), el('button', { type: 'button', textContent: 'Cancelar', onclick: drawFavorites }));
      form.onsubmit = async (e) => { e.preventDefault(); if (await nav.ask('editFavorite', { url: f.url, title: name.value, to: to.value })) drawFavorites(); else { to.setCustomValidity('Endereço inválido ou já nos favoritos'); to.reportValidity(); to.oninput = () => to.setCustomValidity(''); } };
      line.draggable = false; line.replaceChildren(form); name.focus();
    } });
    const del = el('button', { className: 'act', onclick: () => { nav.cmd('removeFavorite', f.url); line.remove(); } }, cross());
    del.setAttribute('aria-label', 'Remover dos favoritos');
    line.append(open, edit, del);
    draggable(line, f.url, () => setTimeout(drawFavorites, 60));
    return line;
  }), ...(list.length ? [] : [el('p', { textContent: text ? 'Nada encontrado.' : 'Clique na estrela ao lado do endereço para guardar um site aqui.' })]));
}
$('fsearch').oninput = drawFavorites;

// ---------- configurações ----------
// Seletor de cor com o código ao lado, para copiar e colar.
function colorField(value, label, change) {
  const pick = el('input', { type: 'color', value }), hex = el('input', { className: 'hex', value, maxLength: 7, spellcheck: false });
  pick.setAttribute('aria-label', label); hex.setAttribute('aria-label', `${label}, código`);
  pick.oninput = () => { hex.value = pick.value; change(pick.value); };
  hex.oninput = () => { const v = hex.value.startsWith('#') ? hex.value : `#${hex.value}`; if (/^#[0-9a-f]{6}$/i.test(v)) { pick.value = v; change(v.toLowerCase()); } };
  return el('div', { className: 'controls' }, pick, hex);
}
// Ícones das configurações: só o traçado, desenhado com o mesmo estilo dos botões da barra.
const ICONS = {
  gesto: 'M8.500 8 4.500 12l4 4M4.500 12h15M15.500 8l4 4-4 4',
  abrir: 'M12 4.5v7M7.8 7.2a6.8 6.8 0 1 0 8.4 0', aparencia: 'M12 4.5a7.5 7.5 0 1 0 0 15c1.3 0 1.8-.9 1.4-1.900-.5-1.300.2-2.300 1.600-2.300h1.700a2.800 2.800 0 0 0 2.800-2.800C19.500 8 16.200 4.500 12 4.500M8.300 11.800h.01M10.300 8.500h.01M14.200 8.500h.01', velocidade: 'M13 4 6.500 13.500H12L11 20l6.500-9.500H12z',
  privacidade: 'M12 4.5 6 6.800v4.700c0 3.700 2.500 6.600 6 8 3.500-1.400 6-4.300 6-8V6.800zM9.500 12l1.800 1.800 3.300-3.600', atualizacoes: 'M18.500 10.500A6.800 6.800 0 0 0 6.300 8.200M5.500 5v3.500H9M5.500 13.500a6.800 6.800 0 0 0 12.200 2.300M18.500 19v-3.500H15',
  janela: 'M6 5.500h12a1.500 1.500 0 0 1 1.500 1.500v10a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 17V7A1.500 1.500 0 0 1 6 5.500M4.500 9.500h15', modo: 'M18.800 14A7.200 7.200 0 0 1 10 5.200 7.200 7.200 0 1 0 18.800 14', gota: 'M12 4.500c3 3.300 5 5.800 5 8.500a5 5 0 0 1-10 0c0-2.700 2-5.200 5-8.500',
  pincel: 'm14.500 6.500 3 3M5.500 18.500l.8-3.800 9.200-9.200a1.400 1.400 0 0 1 2 0l1 1a1.400 1.400 0 0 1 0 2l-9.200 9.200z', letra: 'M6 18.500 11.300 5.500h1.400L18 18.500M8 14h8', relogio: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M12 8v4.200l2.700 1.800', altura: 'M12 4.500v15M9 7.500l3-3 3 3M9 16.500l3 3 3-3',
  estrela: 'm12 4.800 2.200 4.600 5 .7-3.600 3.500.9 5-4.500-2.400-4.500 2.400.9-5-3.600-3.500 5-.7z', escudo: 'M12 4.500 6 6.800v4.700c0 3.700 2.500 6.600 6 8 3.500-1.400 6-4.300 6-8V6.800z', contraste: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15v15M12 9h5.800M12 12h7.400M12 15h5.800', grade: 'M5.500 5.500h5v5h-5zM13.500 5.500h5v5h-5zM5.500 13.500h5v5h-5zM13.500 13.500h5v5h-5z', desfazer: 'M8.500 6 5 9.500 8.500 13M5 9.500h9a4.500 4.500 0 0 1 0 9h-3',
  barra: 'M5 5.500h14a1.500 1.500 0 0 1 1.500 1.500v10a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 17V7A1.500 1.500 0 0 1 5 5.500M3.500 10h17M6.500 7.800h.01M9 7.800h.01',
  downloads: 'M12 4.500v10M7.500 10.500 12 15l4.500-4.500M5.500 19h13',
  pasta: 'M4.500 7.500A1.500 1.500 0 0 1 6 6h3.500l2 2H18a1.500 1.500 0 0 1 1.500 1.500v7A1.500 1.500 0 0 1 18 18H6a1.500 1.500 0 0 1-1.500-1.500z',
  pergunta: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M9.800 9.500a2.300 2.300 0 1 1 3.200 2.100c-.7.300-1 .8-1 1.500v.4M12 16.300h.01',
  arquivo: 'M7 4.500h6.500L18 9v9.500a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1M13.500 4.500V9H18',
  chip: 'M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M10 10h4v4h-4zM10 4.500V7M14 4.500V7M10 17v2.500M14 17v2.500M4.500 10H7M4.500 14H7M17 10h2.500M17 14h2.500',
  busca: 'M10.800 17a6.200 6.200 0 1 0 0-12.400 6.200 6.200 0 0 0 0 12.400M15.400 15.400l4.100 4.100', globo: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M4.500 12h15M12 4.500c4.500 4.500 4.500 10.500 0 15-4.500-4.500-4.500-10.500 0-15', lixo: 'M5.500 7.500h13M9.500 7.500V5h5v2.500M7.200 7.500l.8 11h8l.8-11M10.500 11v4.500M13.500 11v4.500', biscoito: 'M12 4.500a7.500 7.500 0 1 0 7.500 7.500 3 3 0 0 1-3.700-3.700A3 3 0 0 1 12 4.500M9 10.500h.01M9.800 15h.01M14.300 14.300h.01', info: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M12 11.200v4.600M12 8.300h.01', seta: 'm8.500 10.500 3.500 3.500 3.500-3.500',
};
function glyph(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', ICONS[name]); svg.append(path);
  return svg;
}
let section = 'abrir'; // seção aberta; continua a mesma ao voltar para as configurações
async function drawSettings() {
  const v = await nav.ask('settings');
  const set = (name, value) => { nav.cmd('setting', { name, value }); v[name] = value; };
  const line = (sign, title, note, control) => el('div', { className: 'option' }, ...(sign ? [el('span', { className: 'sign' }, glyph(sign))] : []), el('div', { className: 'about' }, el('b', { textContent: title }), el('small', { textContent: note })), control);
  const pickOne = (name, list, label) => {
    const box = el('div', { className: name === 'color' ? 'colors' : 'choice' });
    const mark = () => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === v[name])); };
    for (const [id, text] of list) {
      const b = el('button', { textContent: text, title: text, onclick: () => { set(name, id); mark(); if (name === 'color') after(); } });
      b.dataset.v = id; b.setAttribute('aria-label', text); box.append(b);
    }
    box.setAttribute('aria-label', label); mark();
    return box;
  };
  const menu = (name, list, label) => { const m = el('select', { onchange: () => { set(name, m.value); if (name === 'start') drawStart(); } }, ...list.map(([id, text]) => el('option', { value: id, textContent: text }))); m.value = v[name]; m.setAttribute('aria-label', label); return el('span', { className: 'select' }, m, glyph('seta')); };
  const check = (name, label) => { const c = el('input', { type: 'checkbox', className: 'switch', checked: v[name], onchange: () => set(name, c.checked) }); c.setAttribute('role', 'switch'); c.setAttribute('aria-label', label); return c; };
  const after = () => setTimeout(drawSettings, 80);
  const size = () => {
    const out = el('output', { textContent: `${v.barSize} px` }), bar = el('input', { type: 'range', min: v.bar[0], max: v.bar[1], step: 1, value: v.barSize });
    bar.setAttribute('aria-label', 'Altura da barra');
    let wait = 0;
    const show = () => { sliding = true; out.textContent = `${bar.value} px`; document.body.style.setProperty('--size', `${bar.value}px`); document.body.dataset.low = bar.value < 70; clearTimeout(wait); wait = setTimeout(() => { sliding = false; set('barSize', Number(bar.value)); }, 150); };
    bar.oninput = show;
    const to = (n) => () => { bar.value = n; show(); };
    return el('div', { className: 'controls' }, bar, out, el('button', { textContent: 'Compacta', onclick: to(60) }), el('button', { textContent: 'Normal', onclick: to(84) }));
  };
  const own = v.themes.find((t) => t.id === v.color);
  const editor = (t) => {
    preview = true;
    const box = el('div', { className: 'editor' }), name = el('input', { className: 'name', value: t.name, maxLength: 30, placeholder: 'Nome do tema' });
    name.setAttribute('aria-label', 'Nome do tema');
    const part = (key, title, note) => line('', title, note, colorField(t[key], title, (c) => { t[key] = c; paint(t); }));
    box.append(line('', 'Nome', '', name), part('bg', 'Fundo', 'Barra de endereço e nova aba'), part('strip', 'Faixa das abas', ''), part('text', 'Texto', ''), part('accent', 'Destaque', 'Relógio, foco e estrela'),
      el('div', { className: 'row' }, button('Salvar tema', () => { preview = false; nav.cmd('saveTheme', { ...t, name: name.value }); after(); }), button('Cancelar', () => { preview = false; paint(state.custom, state.accent); after(); })));
    paint(t);
    $('mine').replaceChildren(box); name.focus();
  };
  const colorsNow = () => ({ bg: current('--bg'), strip: current('--strip'), text: current('--text'), accent: current('--accent') });
  const mine = el('div', { id: 'mine' }, ...v.themes.map((t) => {
    const dot = el('span', { className: 'swatch' }); dot.style.background = `linear-gradient(90deg, ${t.bg} 50%, ${t.accent} 50%)`;
    const del = el('button', { className: 'act', onclick: () => nav.ask('removeTheme', t.id).then(drawSettings) }, cross()); del.setAttribute('aria-label', `Apagar o tema ${t.name}`);
    const chip = el('div', { className: 'theme' }, el('button', { onclick: () => { set('color', t.id); after(); } }, dot, t.name), el('button', { className: 'act wide', textContent: 'Editar', onclick: () => editor({ ...t }) }), del);
    chip.setAttribute('aria-current', String(t.id === v.color));
    return chip;
  }), el('div', { className: 'theme' }, el('button', { id: 'newtheme', textContent: '+ Criar tema', onclick: () => editor({ id: `meu-${Date.now().toString(36)}`, name: '', ...colorsNow() }) })));
  const button = (text, fn) => el('button', { textContent: text, onclick: fn });
  // Endereços da página ou do conjunto: gravam sozinhos ao digitar.
  const startBox = el('div', { id: 'startbox' });
  const drawStart = () => {
    const kind = v.start, set = kind === 'conjunto';
    startBox.hidden = kind !== 'pagina' && !set;
    if (startBox.hidden) return;
    const box = el(set ? 'textarea' : 'input', { value: set ? v.startSet.join('\n') : v.startPage, placeholder: set ? 'Um endereço por linha' : 'Exemplo: g1.globo.com', spellcheck: false });
    box.setAttribute('aria-label', set ? 'Abas do conjunto' : 'Página inicial');
    if (set) box.rows = Math.min(10, Math.max(4, v.startSet.length + 1));
    const note = el('small', { textContent: set ? 'A primeira abre na hora; as outras carregam quando você clica nelas' : '' });
    let wait = 0;
    const save = async () => {
      clearTimeout(wait);
      const r = await nav.ask('saveStart', { kind, text: box.value });
      if (set) v.startSet = r.good; else v.startPage = r.good[0] || '';
      note.textContent = r.bad.length ? `Não parece um endereço: ${r.bad.join(', ')}` : r.good.length ? 'Salvo' : 'Sem endereço, abre uma nova guia';
    };
    box.oninput = () => { clearTimeout(wait); wait = setTimeout(save, 400); };
    box.onblur = save;
    const now = button(set ? 'Usar as abas abertas agora' : 'Usar a última aba com site', async () => { const urls = await nav.ask('openNow'); if (!urls.length) { note.textContent = 'Nenhum site aberto agora'; return; } box.value = set ? urls.join('\n') : urls.at(-1); save(); });
    startBox.replaceChildren(box, el('div', { className: 'controls' }, now, note));
  };
  drawStart();
  preview = false; paint(own, v.accent);
  const card = (title, ...rows) => el('div', { className: 'group' }, ...(title ? [el('h3', { textContent: title })] : []), el('div', { className: 'card' }, ...rows));
  // Quantas páginas preparadas foram abertas de verdade. Só totais, guardados neste computador.
  const hitsCard = () => {
    const box = card('Páginas preparadas nos últimos 30 dias');
    const pct = (a, b) => `${Math.round((a / b) * 100)}%`, pages = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'página' : 'páginas'}`;
    const names = { pagina: 'Links em destaque', digitar: 'Ao digitar um site', pesquisa: 'Pesquisas do Google', mouse: 'Pelo mouse' };
    const draw = (h) => {
      const rows = !h.made ? [line('grade', 'Ainda sem contagem', 'Aparece depois que o Falcon preparar a primeira página', '')] : [
        line('grade', `${pct(h.used, h.made)} foram abertas`, `${pages(h.made)}: ${h.used} com uso, ${h.made - h.used - h.failed} sem uso, ${h.failed} com falha`, button('Zerar', async () => draw(await nav.ask('clearHits')))),
        ...h.kinds.filter((k) => k.made).map((k) => line('', names[k.kind], `${k.used} de ${pages(k.made)}`, el('b', { textContent: pct(k.used, k.made) }))),
        ...(h.used + h.normal ? [line('', 'Aberturas que já estavam adiantadas', `${h.used} de ${h.used + h.normal}; ${h.ready} já tinham terminado de carregar`, el('b', { textContent: pct(h.used, h.used + h.normal) }))] : [])];
      box.querySelector('.card').replaceChildren(...rows);
    };
    nav.ask('hits').then(draw);
    return box;
  };
  const danger = (text, fn) => Object.assign(button(text, fn), { className: 'danger' });
  const tierName = { forte: 'forte', medio: 'intermediário', modesto: 'modesto' }[v.machine.tier];
  const tierNote = { forte: 'O Falcon usa a sobra para deixar mais páginas prontas e as abas vivas por mais tempo.', medio: 'O Falcon adianta as páginas mais prováveis sem apertar a memória.', modesto: 'O Falcon gasta só com o que está na tela e com o próximo clique.' }[v.machine.tier];
  const dirBox = el('div', { className: 'controls' });
  const drawDir = (dir, custom) => dirBox.replaceChildren(
    ...(custom ? [button('Usar a pasta Downloads', async () => { const d = await nav.ask('resetDownloadDir'); drawDir(d, false); dirNote.textContent = d; })] : []),
    button('Escolher…', async () => { const d = await nav.ask('chooseDownloadDir'); drawDir(d, d !== v.downloadDir || custom); dirNote.textContent = d; }));
  const dirLine = line('pasta', 'Pasta dos downloads', v.downloadDir, dirBox), dirNote = dirLine.querySelector('small');
  drawDir(v.downloadDir, v.customDir);
  const sections = [
    ['abrir', 'Geral', 'Como o Falcon começa e com que programas ele conversa', () => [
      card('Ao abrir',
        line('abrir', 'Começar com', 'Vale na próxima vez que você abrir', menu('start', [['continuar', 'De onde parei'], ['nova', 'Uma nova guia'], ['pagina', 'Uma página específica'], ['conjunto', 'Um conjunto de abas']], 'Começar com')),
        startBox,
        line('janela', 'Janela', 'Em tela cheia (F11) não dá para arrastar a janela', menu('windowMode', [['ultima', 'Como deixei ao fechar'], ['maximizada', 'Maximizada'], ['cheia', 'Em tela cheia']], 'Janela')),
        line('gesto', 'Voltar e avançar com dois dedos', 'No touchpad, deslize para o lado. Se a página puder rolar para esse lado, ela rola', check('gestures', 'Voltar e avançar com dois dedos'))),
      card('Sistema',
        line('globo', 'Navegador padrão', 'Links abertos em outros programas passam a abrir no Falcon', button('Tornar padrão', () => nav.cmd('makeDefault'))))]],
    ['aparencia', 'Aparência', 'Cores e letras', () => [
      card('Tema',
        line('modo', 'Modo', 'Vale também para os sites que têm versão escura', pickOne('theme', [['dark', 'Escuro'], ['light', 'Claro'], ['system', 'Do sistema']], 'Modo')),
        el('div', { className: 'option tall' }, line('gota', 'Cor do tema', 'Void é o mais escuro: preto puro e texto suave', ''), pickOne('color', [['areia', 'Areia'], ['oceano', 'Oceano'], ['floresta', 'Floresta'], ['vinho', 'Vinho'], ['violeta', 'Violeta'], ['grafite', 'Grafite'], ['preto', 'Contraste'], ['void', 'Void']], 'Cor do tema')),
        el('div', { className: 'option tall' }, line('aparencia', 'Meus temas', 'Escolha cada cor do seu jeito', ''), mine),
        ...(own ? [] : [line('pincel', 'Cor do destaque', v.accent ? 'Escolhida por você' : 'A do próprio tema', el('div', { className: 'controls' }, ...(v.accent ? [button('Usar a do tema', () => { set('accent', ''); after(); })] : []), colorField(v.accent || current('--accent'), 'Cor do destaque', (c) => { paint(null, c); clearTimeout(picking); picking = setTimeout(() => { picking = 0; set('accent', c); }, 200); })))])),
      card('Letras e sites',
        line('letra', 'Fonte', 'Na interface do navegador; os sites usam as deles', menu('font', [['sistema', 'Do sistema'], ['inter', 'Inter'], ['manrope', 'Manrope'], ['outfit', 'Outfit'], ['grotesk', 'Space Grotesk'], ['mono', 'JetBrains Mono'], ['lora', 'Lora (serifada)']], 'Fonte')),
        line('contraste', 'Escurecer todos os sites', 'Alguns podem ficar estranhos. Vale ao reabrir o navegador', check('forceDark', 'Escurecer todos os sites')))]],
    ['barra', 'Barra e nova aba', 'O que fica no topo e na aba vazia', () => [
      card('Barra',
        line('altura', 'Altura da barra', 'Abas, endereço e botões acompanham', size()),
        line('estrela', 'Barra de favoritos', 'Aparece quando você tem algum favorito', check('favBar', 'Barra de favoritos')),
        line('escudo', 'Escudo do bloqueador', 'Mostra na barra quantos anúncios foram bloqueados. O bloqueio funciona mesmo sem ele', check('showShield', 'Escudo do bloqueador'))),
      card('Nova aba',
        line('relogio', 'Relógio', '', menu('clock', [['moderno', 'Moderno'], ['contorno', 'Contorno'], ['fino', 'Fino'], ['analogico', 'Analógico'], ['oculto', 'Ocultar']], 'Relógio da nova aba')),
        line('grade', 'Sites mais visitados', '', check('showSites', 'Sites mais visitados na nova aba')),
        ...(v.hidden ? [line('desfazer', 'Sites removidos da nova aba', `${v.hidden} no total`, button('Trazer de volta', () => { nav.cmd('restoreSites'); setTimeout(drawSettings, 50); }))] : []))]],
    ['velocidade', 'Velocidade', 'Quanto o Falcon se adianta por você', () => [card('',
      line('chip', `Este computador: ${tierName}`, `${v.machine.text}. ${tierNote}`, ''),
      line('velocidade', 'Páginas prontas antes do clique', 'Máximo abre várias e usa mais RAM e internet. Equilibrado abre uma por vez', pickOne('speed', [['maximo', 'Máximo'], ['equilibrado', 'Equilibrado'], ['desligado', 'Desligado']], 'Páginas prontas antes do clique')),
      line('abrir', 'Ficar de prontidão ao fechar', v.machine.tier === 'modesto' ? 'Neste computador fica desligado, para sobrar RAM' : 'Abre de novo quase na hora. Usa uns 300 MB de RAM e sai sozinho se faltar memória', check('standby', 'Ficar de prontidão ao fechar')),
      line('chip', 'Vídeo pela placa de vídeo', 'Desligue se a imagem piscar, travar ou aparecer com defeito. Vale ao reabrir o navegador', check('gpu', 'Vídeo pela placa de vídeo')),
      line('globo', 'DNS', 'Quem encontra o endereço dos sites', menu('dns', v.dnsList, 'DNS'))), hitsCard()]],
    ['privacidade', 'Privacidade', 'O que fica guardado neste computador e o que sai dele', () => [
      card('Histórico',
        line('relogio', 'Guardar histórico', 'Prazos novos apagam o que for mais antigo na próxima abertura', menu('keep', [['sempre', 'Sempre'], ['90', 'Por 90 dias'], ['30', 'Por 30 dias'], ['7', 'Por 7 dias'], ['sair', 'Apagar tudo ao fechar'], ['nunca', 'Não guardar novas visitas']], 'Guardar histórico')),
        line('lixo', 'Apagar histórico', 'Escolha o período', danger('Apagar…', () => nav.ask('clearHistory')))),
      card('Sites e pesquisa',
        line('busca', 'Previsões do Google', 'Envia ao Google o que você digita na barra, para sugerir sites e já deixar a pesquisa aberta. Ela pode aparecer na atividade da sua conta Google', check('suggestions', 'Previsões do Google')),
        line('biscoito', 'Cookies e dados dos sites', 'Sai de todas as contas', danger('Limpar…', async (e) => { const b = e.target; if (await nav.ask('clearData')) b.textContent = 'Limpo'; })))]],
    ['downloads', 'Downloads', 'Onde os arquivos baixados ficam', () => [card('',
      dirLine,
      line('pergunta', 'Perguntar onde salvar', 'Abre a janela de salvar a cada download', check('askSave', 'Perguntar onde salvar')),
      line('downloads', 'Arquivos baixados', 'A lista com tudo o que você baixou (Ctrl+J)', button('Ver downloads', () => nav.cmd('downloads'))))]],
    ['atualizacoes', 'Atualizações', 'A versão que você usa e as próximas', () => [card('', ...(v.canUpdate ? [
      line('atualizacoes', 'Versões novas', 'Procura no GitHub ao abrir e a cada 6 horas', menu('updates', [['avisar', 'Avisar e esperar meu clique'], ['auto', 'Baixar sozinho'], ['nunca', 'Não procurar']], 'Versões novas')),
      line('info', `Você tem o Falcon ${v.version}`, '', el('div', { className: 'controls' }, button('O que mudou', () => nav.cmd('releasePage')), button('Procurar agora', async (e) => {
        const b = e.target; b.disabled = true; b.textContent = 'Procurando…';
        const r = await nav.ask('checkUpdate');
        b.disabled = false; b.textContent = r === 'nova' ? 'Versão nova: veja o botão no topo' : r === 'atual' ? 'Você já tem a mais recente' : 'Não deu para procurar agora';
      }))),
    ] : [line('info', `Falcon ${v.version}`, 'Aberto direto do código: atualize pelo Git', '')]))]],
  ];
  const top = $('sbody')?.scrollTop || 0; // redesenhar ao trocar de cor não pode perder o lugar
  const body = el('div', { id: 'sbody' }), side = el('nav', { id: 'snav' }, el('h1', { textContent: 'Configurações' }));
  const show = (id) => {
    section = id;
    for (const b of side.querySelectorAll('button')) if (b.dataset.v === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    for (const p of body.children) p.hidden = p.dataset.v !== id;
    body.scrollTop = 0;
  };
  for (const [id, title, note, rows] of sections) {
    const go = el('button', { title }, glyph(id), el('span', { textContent: title })), page = el('div', {}, el('h2', { textContent: title }), el('p', { textContent: note }), ...rows());
    go.setAttribute('aria-label', title); go.dataset.v = page.dataset.v = id;
    press(go, () => show(id));
    side.append(go); body.append(page);
  }
  show(section);
  $('settings').replaceChildren(side, body);
  body.scrollTop = top;
}
$('min').onclick = () => nav.cmd('minimize');
$('max').onclick = () => nav.cmd('maximize');
$('quit').onclick = () => nav.cmd('quit');
press($('menu'), () => nav.cmd('menu'));
address.onfocus = () => address.select();
address.onblur = () => { editing = false; closeSuggest(); address.value = state.url || ''; };
address.onkeydown = (e) => {
  if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    pick((picked + (e.key === 'ArrowDown' ? 1 : picked < 0 ? 0 : -1) + items.length) % items.length);
  }
  if (e.key === 'Escape') { editing = false; closeSuggest(); address.value = state.url; address.select(); } };
$('go').onsubmit = (e) => { e.preventDefault(); const text = address.value, it = items[picked]; editing = false; closeSuggest(); if (it) open(it); else if (completed?.text === text) nav.cmd('openUrl', completed.url); else nav.cmd('navigate', text); };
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
