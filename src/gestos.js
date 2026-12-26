'use strict';
// Dois dedos de lado no touchpad: volta ou avança. Vale nas páginas e nas telas do Falcon (nova aba, histórico...).
// deltaX negativo volta: é o lado em que ficaria a página anterior, e o que o Chrome usa.
const { ipcRenderer } = require('electron');

const START = 24, FIRE = 150, IDLE = 180; // pixels para começar a mostrar e para valer; pausa que separa dois gestos, em ms
if (process.isMainFrame) {
  // Começa ocupado: se a página abriu no meio de um gesto, o resto dele não conta como outro.
  let last = performance.now(), dead = true, x = 0, y = 0, can = null, asked = false, fine = false, chip = null, hide = 0;
  const reset = () => { dead = false; x = 0; y = 0; can = null; asked = false; fine = false; };
  // Algo embaixo dos dedos ainda pode rolar para esse lado (carrossel, tabela, mapa)? Então o gesto é da página.
  const scrolls = (path, dx) => {
    for (const el of path) {
      if (!(el instanceof Element)) continue;
      const root = el === document.scrollingElement, room = el.scrollWidth - el.clientWidth;
      if (room < 2 && !root) continue;
      const css = getComputedStyle(el);
      if (!root && !/auto|scroll/.test(css.overflowX)) continue;
      if (/none|contain/.test(css.overscrollBehaviorX)) return true; // o site pediu para não navegar por gesto
      if (root && /hidden|clip/.test(css.overflowX)) continue;
      const at = el.scrollLeft, rtl = css.direction === 'rtl';
      if (dx < 0 ? at > (rtl ? 1 - room : 1) : at < (rtl ? 0 : room) - 1) return true;
    }
    return false;
  };
  // Seta na borda, que acompanha os dedos. Fica fora do alcance do CSS do site.
  const show = (step, part) => {
    if (!chip) {
      chip = document.createElement('div');
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), arrow = document.createElementNS(ns, 'path');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '22'); svg.setAttribute('height', '22');
      arrow.setAttribute('fill', 'none'); arrow.setAttribute('stroke', '#fff'); arrow.setAttribute('stroke-width', '2'); arrow.setAttribute('stroke-linecap', 'round'); arrow.setAttribute('stroke-linejoin', 'round');
      svg.append(arrow); chip.attachShadow({ mode: 'closed' }).append(svg); chip.arrow = arrow;
      const css = { all: 'initial', position: 'fixed', top: 'calc(50% - 22px)', width: '44px', height: '44px', 'border-radius': '50%', background: 'rgba(24,24,27,.86)', 'box-shadow': '0 2px 12px rgba(0,0,0,.35)', display: 'flex', 'align-items': 'center', 'justify-content': 'center', 'z-index': '2147483647', 'pointer-events': 'none' };
      for (const k in css) chip.style.setProperty(k, css[k], 'important');
      chip.setAttribute('aria-hidden', 'true');
    }
    chip.arrow.setAttribute('d', step < 0 ? 'M19 12H5.500M11 6l-6 6 6 6' : 'M5 12h13.500M13 6l6 6-6 6');
    const side = step < 0 ? 'left' : 'right';
    chip.style.setProperty('left', 'auto', 'important'); chip.style.setProperty('right', 'auto', 'important');
    chip.style.setProperty(side, `${Math.round(-44 + 60 * part)}px`, 'important');
    chip.style.setProperty('opacity', String(0.35 + 0.65 * part), 'important');
    if (!chip.isConnected) document.documentElement.append(chip);
  };
  const gone = () => { chip?.remove(); };

  ipcRenderer.on('gesto-espera', () => { last = performance.now(); dead = true; gone(); });
  addEventListener('wheel', (e) => {
    const now = performance.now();
    if (now - last > IDLE) reset();
    last = now;
    if (dead || !e.isTrusted) return;
    if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.deltaMode !== 0 || e.defaultPrevented) { dead = true; gone(); return; }
    // Roda de mouse anda em passos inteiros; o touchpad, em pedacinhos.
    if (e.wheelDeltaX % 120 !== 0 || (e.deltaX && Math.abs(e.deltaX) < 40)) fine = true;
    x += e.deltaX; y += e.deltaY;
    const ax = Math.abs(x), ay = Math.abs(y);
    if (ay > START && ay * 2 > ax) { dead = true; gone(); return; } // está rolando a página
    if (ax < START || !fine) return;
    if (!asked) {
      asked = true;
      if (scrolls(e.composedPath(), x)) { dead = true; return; }
      ipcRenderer.invoke('gesto', 0).then((r) => { can = r; if (!r) dead = true; }, () => { dead = true; });
      return;
    }
    if (!can) return;
    const step = x < 0 ? -1 : 1;
    if (!(step < 0 ? can.back : can.forward)) return gone();
    show(step, Math.min(1, ax / FIRE));
    clearTimeout(hide); hide = setTimeout(gone, 350);
    if (ax >= FIRE) { dead = true; ipcRenderer.invoke('gesto', step).catch(() => {}); }
  }, { passive: true });
}
