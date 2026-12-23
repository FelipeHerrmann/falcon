'use strict';
const { app, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const file = () => path.join(app.getPath('userData'), 'preferencias.json');
const prefs = { theme: 'dark', forceDark: false, showSites: true, hiddenSites: [], dns: 'rede', dnsEscolhido: false,
  color: 'areia', speed: 'maximo', suggestions: true, keep: 'sempre',
  font: 'sistema', clock: 'moderno', compact: false };
const DEFAULTS = { ...prefs };
// Opções da página de configurações e os valores aceitos.
const OPTIONS = {
  theme: ['dark', 'light', 'system'], color: ['areia', 'oceano', 'floresta', 'vinho', 'violeta', 'grafite', 'preto', 'void'],
  font: ['sistema', 'inter', 'manrope', 'outfit', 'grotesk', 'mono', 'lora'], clock: ['moderno', 'contorno', 'fino', 'analogico', 'oculto'], compact: [true, false],
  speed: ['maximo', 'equilibrado', 'desligado'], keep: ['sempre', '90', '30', '7', 'sair', 'nunca'],
  forceDark: [true, false], showSites: [true, false], suggestions: [true, false],
};

function loadPrefs() {
  try { Object.assign(prefs, JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch { /* primeira execução */ }
  for (const [name, values] of Object.entries(OPTIONS)) if (!values.includes(prefs[name])) prefs[name] = DEFAULTS[name];
  if (!Array.isArray(prefs.hiddenSites)) prefs.hiddenSites = [];
  if (!prefs.dnsEscolhido) prefs.dns = 'rede'; // antes, o Google era gravado como padrão sem ninguém escolher
  nativeTheme.themeSource = prefs.theme;
  // Escurece sites que não têm modo escuro. O Chromium só lê isto ao iniciar.
  if (prefs.forceDark && prefs.theme !== 'light') app.commandLine.appendSwitch('blink-settings', 'forceDarkModeEnabled=true');
}
function setPref(name, value) {
  prefs[name] = value;
  nativeTheme.themeSource = prefs.theme;
  fs.writeFileSync(file(), JSON.stringify(prefs));
}
module.exports = { OPTIONS, prefs, loadPrefs, setPref };
