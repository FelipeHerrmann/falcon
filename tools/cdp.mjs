// Cliente mínimo do protocolo de depuração do Chromium.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 15000, what = 'condição') {
  const end = Date.now() + ms;
  for (;;) { let v; try { v = await fn(); } catch {} if (v) return v; if (Date.now() > end) throw new Error('Tempo esgotado: ' + what); await sleep(50); }
}
let used = 0;
export async function launch(bin, args, { port, env = {}, dir } = {}) {
  port += 20 * used++; // porta nova a cada abertura, para nunca falar com um navegador antigo
  dir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
  const e = { NAV_JANELA: '1', ...process.env, ...env }; // testes não cobrem a tela inteira
  delete e.ELECTRON_RUN_AS_NODE;
  // NAV_BIN testa o programa empacotado em vez do código.
  const packed = bin === process.execPath && process.env.NAV_BIN;
  if (packed) { const all = args; args = (d) => all(d).filter((a) => a !== path.resolve(import.meta.dirname, '..')); bin = packed; }
  const proc = spawn(bin, [...(bin === process.execPath ? ['-r', path.join(import.meta.dirname, 'pega-erro.js')] : []), `--remote-debugging-port=${port}`, ...args(dir)], { env: { ...e, NAV_USER_DATA: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
  let log = ''; proc.stderr.on('data', (d) => { log += d; if (/ERRO DO PROGRAMA/.test(d)) console.log(String(d)); });
  if (used === 1) for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => process.exit(1));
  process.once('exit', () => { if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGKILL'); });
  const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const exited = new Promise((r) => proc.once('exit', r));
  const stop = async () => { proc.kill('SIGTERM'); await Promise.race([exited, sleep(4000)]); if (proc.exitCode === null && !proc.signalCode) { proc.kill('SIGKILL'); await exited; } };
  return { proc, dir, targets, stop, log: () => log };
}
export async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const wait = new Map(); const listeners = [];
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const w = wait.get(m.id); if (!wait.delete(m.id)) return; m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } else listeners.forEach((l) => l(m)); };
  // Página fechada ou muda: erro, nunca espera sem fim.
  ws.onclose = () => { for (const w of wait.values()) w[1](new Error('página fechada')); wait.clear(); };
  const send = (method, params = {}) => new Promise((...w) => { if (ws.readyState !== 1) return w[1](new Error('página fechada')); wait.set(++id, w); const n = id; setTimeout(() => { if (wait.delete(n)) w[1](new Error('sem resposta: ' + method)); }, 25000).unref?.(); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  return { send, ev, on: (l) => listeners.push(l), close: () => ws.close() };
}
// Apaga um perfil de teste e o cache dele na RAM.
export function clean(dir) {
  try { fs.rmSync(path.dirname(fs.readlinkSync(path.join(dir, 'Partitions/web/Cache'))), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { console.log('sobrou', dir); }
}
