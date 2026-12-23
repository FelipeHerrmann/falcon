'use strict';
const { app, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const file = () => path.join(app.getPath('userData'), 'preferencias.json');
const prefs = { theme: 'dark', forceDark: false, showSites: true, hiddenSites: [], dns: 'rede', dnsEscolhido: false };

function loadPrefs() {
  try { Object.assign(prefs, JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch { /* primeira execução */ }
  if (!['light', 'dark', 'system'].includes(prefs.theme)) prefs.theme = 'dark';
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
module.exports = { prefs, loadPrefs, setPref };
