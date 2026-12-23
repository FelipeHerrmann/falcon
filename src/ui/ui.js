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

  Object.assign(document.body.dataset, { color: s.color, font: s.font, clock: s.clock, compact: s.compact });
  $('settings').hidden = s.page !== 'settings';
  if (s.page === 'settings' && (changedTab || $('settings').childElementCount === 0)) drawSettings();
  $('start').hidden = !!s.error || !!s.page;
  $('history').hidden = s.page !== 'history';
  if ((changedTab || s.sites !== shownSites) && !s.url && !s.page) { shownSites = s.sites; drawTop(); }
  if (changedTab && s.page === 'history') { $('hsearch').value = ''; hq.host = ''; drawHistory(); $('hsearch').focus(); }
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
    if (it.url) el.onmouseenter = () => nav.cmd('hint', it.url);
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
async function drawHistory(more = false) {
  const run = ++hrun, box = $('hlist');
  if (more !== true) { chosen.clear(); drawPicked(); }
  for (const [id, key] of [['hview', 'view'], ['hperiod', 'period']]) for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset.v === hq[key]));
  $('hhost').hidden = !hq.host; $('hhost').textContent = `Só ${hq.host}  ×`;
  const skip = more === true ? box.querySelectorAll('.line').length : 0;
  const list = await nav.ask('history', { ...hq, text: $('hsearch').value, skip });
  if (run !== hrun) return;
  const out = [];
  let day = skip ? [...box.querySelectorAll('h2')].at(-1)?.textContent : '';
  for (const it of list) {
    const when = new Date(it.last);
    const del = el('button', {}, cross());
    if (hq.view === 'sites') {
      const open = row({ title: it.host, url: '', icon: it.icon });
      open.tabIndex = 0; open.lastChild.textContent = `${it.visits} visita${it.visits > 1 ? 's' : ''} em ${it.pages} página${it.pages > 1 ? 's' : ''}`;
      open.onclick = () => { hq.host = it.host; hq.view = 'paginas'; $('hsearch').value = ''; drawHistory(); };
      del.setAttribute('aria-label', `Apagar o histórico de ${it.host}`);
      del.onclick = () => nav.ask('removeSite', it.host).then(() => drawHistory());
      out.push(el('div', { className: 'line' }, open, del));
      continue;
    }
    const d = when.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) out.push(el('h2', { textContent: day = d }));
    const open = row(it), check = el('input', { type: 'checkbox' });
    check.setAttribute('aria-label', `Selecionar ${it.title || it.url}`);
    check.onchange = () => { if (check.checked) chosen.add(it.url); else chosen.delete(it.url); drawPicked(); };
    open.tabIndex = 0; open.onclick = () => nav.cmd('openUrl', it.url);
    open.prepend(el('time', { textContent: when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }));
    const line = el('div', { className: 'line' }, check, open, del);
    del.setAttribute('aria-label', 'Remover do histórico');
    del.onclick = () => { nav.cmd('removeHistory', it.url); chosen.delete(it.url); drawPicked(); line.remove(); };
    out.push(line);
  }
  if (!out.length && !skip) out.push(el('p', { textContent: 'Nada por aqui.' }));
  if (list.length === 200) out.push(el('button', { id: 'hmore', textContent: 'Mostrar mais', onclick: () => drawHistory(true) }));
  if (skip) { $('hmore')?.remove(); box.append(...out); } else { box.replaceChildren(...out); box.scrollTop = 0; }
}
for (const [id, key] of [['hview', 'view'], ['hperiod', 'period']]) $(id).onclick = (e) => { const v = e.target.dataset.v; if (v) { hq[key] = v; if (v === 'sites') hq.host = ''; drawHistory(); } };
$('hhost').onclick = () => { hq.host = ''; drawHistory(); };
$('hpicked').onclick = () => { nav.cmd('removeHistory', [...chosen]); drawHistory(); };
$('hsearch').oninput = () => drawHistory();
$('hclear').onclick = () => nav.ask('clearHistory').then(() => drawHistory());

// ---------- configurações ----------
async function drawSettings() {
  const v = await nav.ask('settings');
  const set = (name, value) => { nav.cmd('setting', { name, value }); v[name] = value; };
  const line = (title, note, control) => el('div', { className: 'option' }, el('div', {}, el('b', { textContent: title }), el('small', { textContent: note })), control);
  const pickOne = (name, list, label) => {
    const box = el('div', { className: name === 'color' ? 'colors' : 'choice' });
    const mark = () => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === v[name])); };
    for (const [id, text] of list) {
      const b = el('button', { textContent: name === 'color' ? '' : text, title: text, onclick: () => { set(name, id); mark(); } });
      b.dataset.v = id; b.setAttribute('aria-label', text); box.append(b);
    }
    box.setAttribute('aria-label', label); mark();
    return box;
  };
  const menu = (name, list, label) => { const m = el('select', { onchange: () => set(name, m.value) }, ...list.map(([id, text]) => el('option', { value: id, textContent: text }))); m.value = v[name]; m.setAttribute('aria-label', label); return m; };
  const check = (name, label) => { const c = el('input', { type: 'checkbox', checked: v[name], onchange: () => set(name, c.checked) }); c.setAttribute('aria-label', label); return c; };
  const button = (text, fn) => el('button', { textContent: text, onclick: fn });
  $('settings').replaceChildren(
    el('h1', { textContent: 'Configurações' }),
    el('h2', { textContent: 'Aparência' }),
    line('Modo', 'Vale também para os sites que têm versão escura', pickOne('theme', [['dark', 'Escuro'], ['light', 'Claro'], ['system', 'Do sistema']], 'Modo')),
    line('Cor do tema', 'Void é o mais escuro: preto puro e texto suave', pickOne('color', [['areia', 'Areia'], ['oceano', 'Oceano'], ['floresta', 'Floresta'], ['vinho', 'Vinho'], ['violeta', 'Violeta'], ['grafite', 'Grafite'], ['preto', 'Contraste'], ['void', 'Void']], 'Cor do tema')),
    line('Fonte', 'Na interface do navegador; os sites usam as deles', menu('font', [['sistema', 'Do sistema'], ['inter', 'Inter'], ['manrope', 'Manrope'], ['outfit', 'Outfit'], ['grotesk', 'Space Grotesk'], ['mono', 'JetBrains Mono'], ['lora', 'Lora (serifada)']], 'Fonte')),
    line('Relógio da nova aba', '', menu('clock', [['moderno', 'Moderno'], ['contorno', 'Contorno'], ['fino', 'Fino'], ['analogico', 'Analógico'], ['oculto', 'Ocultar']], 'Relógio da nova aba')),
    line('Modo compacto', 'Barra e abas mais baixas, com mais espaço para os sites', check('compact', 'Modo compacto')),
    line('Escurecer todos os sites', 'Alguns podem ficar estranhos. Vale ao reabrir o navegador', check('forceDark', 'Escurecer todos os sites')),
    line('Sites mais visitados na nova aba', '', check('showSites', 'Sites mais visitados na nova aba')),
    ...(v.hidden ? [line('Sites removidos da nova aba', `${v.hidden} no total`, button('Trazer de volta', () => { nav.cmd('restoreSites'); setTimeout(drawSettings, 50); }))] : []),
    el('h2', { textContent: 'Velocidade' }),
    line('Páginas prontas antes do clique', 'Máximo abre várias e usa mais RAM e internet. Equilibrado abre uma por vez', pickOne('speed', [['maximo', 'Máximo'], ['equilibrado', 'Equilibrado'], ['desligado', 'Desligado']], 'Páginas prontas antes do clique')),
    line('Previsões do Google', 'Envia ao Google o que você digita na barra, para sugerir sites e pesquisas', check('suggestions', 'Previsões do Google')),
    line('DNS', '', menu('dns', v.dnsList, 'DNS')),
    el('h2', { textContent: 'Histórico e privacidade' }),
    line('Guardar histórico', 'Prazos novos apagam o que for mais antigo na próxima abertura', menu('keep', [['sempre', 'Sempre'], ['90', 'Por 90 dias'], ['30', 'Por 30 dias'], ['7', 'Por 7 dias'], ['sair', 'Apagar tudo ao fechar'], ['nunca', 'Não guardar novas visitas']], 'Guardar histórico')),
    line('Apagar histórico', 'Escolha o período', button('Apagar…', () => nav.ask('clearHistory'))),
    line('Cookies e dados dos sites', 'Sai de todas as contas', button('Limpar…', async (e) => { const b = e.target; if (await nav.ask('clearData')) b.textContent = 'Limpo'; })),
    el('p', { textContent: `Falcon ${v.version}` }),
  );
}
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
