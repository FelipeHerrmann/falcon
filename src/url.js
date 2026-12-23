'use strict';
const SEARCH = 'https://www.google.com/search?q=';

function isWebUrl(u) {
  try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; }
}

// Decide se o texto digitado é um endereço ou uma pesquisa.
function toUrl(input) {
  const text = input.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text) && isWebUrl(text)) return new URL(text).href;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(text);
  const domain = /^([\p{L}\p{N}-]+\.)+(\p{L}{2,}|xn--[\w-]+)(:\d+)?([/?#]\S*)?$/iu.test(text);
  const ip = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]\S*)?$/.test(text);
  if (!/\s/.test(text) && (local || domain || ip)) {
    const url = `${local || ip ? 'http' : 'https'}://${text}`;
    if (isWebUrl(url)) return new URL(url).href;
  }
  return SEARCH + encodeURIComponent(text);
}
module.exports = { toUrl, isWebUrl, SEARCH };
