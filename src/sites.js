'use strict';
// Sites populares: completam o endereço enquanto o histórico ainda está vazio.
const POPULAR = require('./lista-sites');

function popular(text) {
  const t = text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (t.length < 2) return null;
  const hit = POPULAR.find((h) => h.replace(/^www\./, '').startsWith(t));
  return hit ? { host: hit.replace(/^www\./, ''), origin: `https://${hit}`, visits: 0, typedLength: t.length } : null;
}
// Outros sites conhecidos que combinam com o texto, para a lista de sugestões.
const bare = (h) => h.replace(/^www\./, '');
function guesses(text, max = 3) {
  const t = bare(text.trim().toLowerCase().replace(/^https?:\/\//, ''));
  if (t.length < 2 || /[\s/?#]/.test(t)) return [];
  const starts = POPULAR.filter((h) => bare(h).startsWith(t));
  const inside = t.length < 3 ? [] : POPULAR.filter((h) => !starts.includes(h) && bare(h).split('.').slice(0, -1).some((part) => part.startsWith(t)));
  return [...starts, ...inside].slice(0, max).map((h) => ({ kind: 'site', title: siteLabel(bare(h)), url: `https://${h}/`, host: bare(h) }));
}
const popularOrigin = (host) => { const h = host.replace(/^www\./, ''); const hit = POPULAR.find((x) => x.replace(/^www\./, '') === h); return hit && `https://${hit}`; };

const SEARCH_HOST = /^(www\.google\.(com|com\.br)|duckduckgo\.com|www\.bing\.com)$/;
// Endereços que parecem entrar, sair, confirmar ou comprar nunca são abertos antes do clique.
const RISKY = /log-?(in|out|off)|sign-?(in|out|up)|sair|entrar|auth|token|confirm|verif|reset|delet|remov|exclu|unsub|cart|carrinho|checkout|comprar|download|\.(zip|exe|deb|pdf|dmg|iso|apk|msi)\b/i;

// Pré-abrir um vídeo faria ele tocar escondido antes do clique.
const VIDEO = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv)$/;
const isGoto = (url) => /^https:\/\/www\.google\.(com|com\.br)\/goto\?/.test(url);
// Resultado de busca que leva a outro site.
function isSearchResult(from, to) {
  try {
    const a = new URL(from), b = new URL(to);
    if (!SEARCH_HOST.test(a.hostname) || b.protocol !== 'https:' || VIDEO.test(b.hostname)) return false;
    // O Google leva aos resultados por /goto. Anúncios usam /aclk e ficam de fora.
    if (isGoto(to)) return a.hostname === b.hostname;
    return !/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|googleadservices\.com|doubleclick\.net)$/.test(b.hostname) && !RISKY.test(b.pathname + b.search);
  } catch { return false; }
}
// E-mail, conversas, contas e bancos: nada é aberto antes do clique (links de uso único, sessões, pagamentos).
const PRIVATE = /(^|\.)(accounts\.|mail\.|outlook\.|webmail|login\.|auth\.|conta|sso\.|pay|chat|web\.whatsapp\.com|web\.telegram\.org|discord\.com|slack\.com|teams\.)|banco|bank|(^|\.)(itau|bradesco|santander|caixa|bb|nubank|inter|sicredi|sicoob|picpay|mercadopago|paypal)\.|\.gov\.br$/i;
const ACTION = /[/?&=](add|like|vote|follow|unfollow|share|report|edit|action|do|cancel|cancelar|assinar|subscribe|pay|pagar|order|pedido|buy|print|export|refresh|switch|activate|accept|approve|invite|admin|wp-admin|api|ajax|cgi-bin)([/?&=._-]|$)|\.do([/?]|$)/i;
// Títulos de notícia ("ministro-confirma-reuniao-do-conselho-hoje") não são ações.
const withoutTitles = (path) => path.split('/').filter((part) => part.split('-').length < 6).join('/');
const FILE = /\.(pdf|zip|rar|7z|gz|exe|deb|rpm|appimage|dmg|iso|apk|msi|mp3|mp4|mkv|docx?|xlsx?|pptx?|csv|torrent)$/i;
// Link comum de qualquer site que pode ser aberto antes do clique.
function isSafeLink(from, to) {
  if (isSearchResult(from, to)) return true;
  try {
    const a = new URL(from), b = new URL(to);
    if (SEARCH_HOST.test(a.hostname) || SEARCH_HOST.test(b.hostname) || b.protocol !== 'https:' || b.username || VIDEO.test(b.hostname)) return false;
    if (a.origin === b.origin && a.pathname === b.pathname && a.search === b.search) return false; // âncora na mesma página
    if (PRIVATE.test(a.hostname) || PRIVATE.test(b.hostname) || FILE.test(b.pathname)) return false;
    // Para outro site, só endereços sem parâmetros: a página de origem não pode disparar ações nele.
    if (a.origin !== b.origin && b.search) return false;
    const what = withoutTitles(b.pathname) + b.search;
    return !RISKY.test(what) && !ACTION.test(what);
  } catch { return false; }
}
// Endereço do histórico ou da lista que pode ser aberto enquanto a pessoa ainda digita.
function isSafeVisit(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || PRIVATE.test(u.hostname) || isLiveApp(url)) return false;
    if (u.pathname === '/' && !u.search) return true;
    const what = withoutTitles(u.pathname) + u.search;
    return !SEARCH_HOST.test(u.hostname) && !VIDEO.test(u.hostname) && !FILE.test(u.pathname) && !RISKY.test(what) && !ACTION.test(what);
  } catch { return false; }
}
// Mesmo dono: g1.globo.com e ge.globo.com, mas não dois sites .com.br quaisquer.
const siteOf = (url) => { const p = new URL(url).hostname.split('.'); return p.slice(p.at(-1).length === 2 && p.at(-2)?.length <= 3 ? -3 : -2).join('.'); };
const isLikely = (from, to) => isSearchResult(from, to) || (isSafeLink(from, to) && siteOf(from) === siteOf(to));
// Aplicativos que só aceitam uma janela ou mantêm conversa ao vivo: nunca ganham uma cópia escondida.
const LIVE_APP = /(^|\.)(mail|outlook|chat|chatgpt|claude|gemini|copilot|perplexity|whatsapp|telegram|discord|slack|teams|messenger|meet|zoom|calendar)\./i;
const isLiveApp = (url) => { try { return LIVE_APP.test(new URL(url).hostname); } catch { return false; } };

// Nomes que as pessoas digitam para abrir um site cujo endereço começa diferente.
const NAMED = [
  ['WhatsApp', 'https://web.whatsapp.com/', ['whatsapp', 'zap', 'zapzap']], ['Gmail', 'https://mail.google.com/', ['gmail']],
  ['Google Drive', 'https://drive.google.com/', ['drive']], ['Google Maps', 'https://www.google.com/maps', ['maps']],
  ['Google Agenda', 'https://calendar.google.com/', ['agenda']], ['Google Tradutor', 'https://translate.google.com/', ['tradutor']],
  ['Outlook', 'https://outlook.live.com/', ['outlook', 'hotmail']], ['Telegram', 'https://web.telegram.org/', ['telegram']],
];
function named(text) {
  const t = text.trim().toLowerCase();
  const hit = /^[a-z]{3,}$/.test(t) && NAMED.find(([, , names]) => names.some((n) => n === t || t.length >= 4 && n.startsWith(t)));
  return hit ? { title: hit[0], url: hit[1] } : null;
}
// Atalhos da nova aba enquanto o histórico é curto, e nomes amigáveis para os sites conhecidos.
const STARTERS = [['Google', 'https://www.google.com'], ['YouTube', 'https://www.youtube.com'], ['WhatsApp', 'https://web.whatsapp.com'], ['Gmail', 'https://mail.google.com'],
  ['Instagram', 'https://www.instagram.com'], ['Amazon', 'https://www.amazon.com.br'], ['Mercado Livre', 'https://www.mercadolivre.com.br'], ['G1', 'https://g1.globo.com']];
const LABELS = { 'pt.wikipedia.org': 'Wikipédia', 'github.com': 'GitHub', 'facebook.com': 'Facebook', 'uol.com.br': 'UOL', 'netflix.com': 'Netflix', 'x.com': 'X', 'chatgpt.com': 'ChatGPT', 'claude.ai': 'Claude',
  ...Object.fromEntries(STARTERS.map(([n, u]) => [new URL(u).host.replace(/^www\./, ''), n])) };
const siteLabel = (host) => LABELS[host] || host;
module.exports = { guesses, isSafeVisit, isLikely, isLiveApp, named, siteLabel, STARTERS,  popular, popularOrigin, isSearchResult, isGoto, isSafeLink };
