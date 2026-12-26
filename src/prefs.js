'use strict';
const { app, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const file = () => path.join(app.getPath('userData'), 'preferencias.json');
const prefs = { theme: 'dark', forceDark: false, showSites: true, hiddenSites: [], dns: 'rede', dnsEscolhido: false, dnsAvisado: false,
  color: 'areia', speed: 'maximo', suggestions: true, keep: 'sempre',
  font: 'sistema', clock: 'moderno', barSize: 84,
  accent: '', themes: [], showShield: false, favBar: true,
  windowMode: 'ultima', janela: null, updates: 'avisar', start: 'continuar', startPage: '', startSet: [],
  downloadDir: '', askSave: false, gestures: true,
  standby: true, gpu: true, videoCodec: 'h264' };
const DEFAULTS = { ...prefs };
// Opções da página de configurações e os valores aceitos.
const HEX = /^#[0-9a-f]{6}$/i;
const BAR = [44, 120]; // menor e maior altura da barra, em pixels
const OPTIONS = {
  theme: ['dark', 'light', 'system'], color: (v) => ['areia', 'oceano', 'floresta', 'vinho', 'violeta', 'grafite', 'preto', 'void'].includes(v) || prefs.themes.some((t) => t.id === v),
  font: ['sistema', 'inter', 'manrope', 'outfit', 'grotesk', 'mono', 'lora'], clock: ['moderno', 'contorno', 'fino', 'analogico', 'oculto'], barSize: (v) => Number.isInteger(v) && v >= BAR[0] && v <= BAR[1],
  accent: (v) => v === '' || HEX.test(v), showShield: [true, false], favBar: [true, false],
  windowMode: ['ultima', 'maximizada', 'cheia'], updates: ['avisar', 'auto', 'nunca'], start: ['continuar', 'nova', 'pagina', 'conjunto'], speed: ['maximo', 'equilibrado', 'desligado'], keep: ['sempre', '90', '30', '7', 'sair', 'nunca'],
  forceDark: [true, false], showSites: [true, false], suggestions: [true, false], askSave: [true, false], gestures: [true, false], standby: [true, false], gpu: [true, false],
};

const accepts = (name, value) => Object.hasOwn(OPTIONS, name) && (Array.isArray(OPTIONS[name]) ? OPTIONS[name].includes(value) : OPTIONS[name](value));
// Tema próprio: quatro cores; o resto é calculado a partir delas.
function cleanTheme(t) {
  if (!t || !/^meu-\w{1,20}$/.test(t.id) || ![t.bg, t.strip, t.text, t.accent].every((c) => HEX.test(c))) return null;
  return { id: t.id, name: String(t.name || '').trim().slice(0, 30) || 'Meu tema', bg: t.bg, strip: t.strip, text: t.text, accent: t.accent };
}

function loadPrefs() {
  try { Object.assign(prefs, JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch { /* primeira execução */ }
  if (prefs.compact === true) prefs.barSize = 64; // opção antiga, antes de a altura ser livre
  delete prefs.compact;
  prefs.themes = (Array.isArray(prefs.themes) ? prefs.themes : []).map(cleanTheme).filter(Boolean);
  for (const name of Object.keys(OPTIONS)) if (!accepts(name, prefs[name])) prefs[name] = DEFAULTS[name];
  if (!['h264', 'vp9', 'av1'].includes(prefs.videoCodec)) prefs.videoCodec = 'h264';
  if (typeof prefs.startPage !== 'string') prefs.startPage = '';
  if (typeof prefs.downloadDir !== 'string' || (prefs.downloadDir && !path.isAbsolute(prefs.downloadDir))) prefs.downloadDir = '';
  if (!Array.isArray(prefs.startSet)) prefs.startSet = [];
  if (!Array.isArray(prefs.hiddenSites)) prefs.hiddenSites = [];
  if (!prefs.dnsEscolhido) prefs.dns = 'rede'; // antes, o Google era gravado como padrão sem ninguém escolher
  nativeTheme.themeSource = prefs.theme;
  // Escurece sites que não têm modo escuro. O Chromium só lê isto ao iniciar.
  if (prefs.forceDark && prefs.theme !== 'light') app.commandLine.appendSwitch('blink-settings', 'forceDarkModeEnabled=true');
}
function setPref(name, value) {
  prefs[name] = value;
  nativeTheme.themeSource = prefs.theme;
  // Grava ao lado e troca: uma queda de energia não deixa o arquivo pela metade.
  try { fs.writeFileSync(file() + '.tmp', JSON.stringify(prefs), { mode: 0o600 }); fs.renameSync(file() + '.tmp', file()); } catch (e) { console.error('Preferências:', e.message); }
}
module.exports = { OPTIONS, BAR, accepts, cleanTheme, prefs, loadPrefs, setPref };
