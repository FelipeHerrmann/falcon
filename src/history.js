'use strict';
const { app } = require('electron');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DAY = 86400000;
const LIMIT = 20000;
// Visitas recentes pesam mais; endereços digitados contam em dobro.
const SCORE = `(visits + 2 * typed) * CASE WHEN last > :now - ${4 * DAY} THEN 1.0 WHEN last > :now - ${14 * DAY} THEN 0.7
  WHEN last > :now - ${31 * DAY} THEN 0.5 WHEN last > :now - ${90 * DAY} THEN 0.3 ELSE 0.1 END`;

function openHistory() {
  const file = path.join(app.getPath('userData'), 'historico.db');
  const db = new DatabaseSync(file);
  require('node:fs').chmodSync(file, 0o600);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS urls (url TEXT PRIMARY KEY, origin TEXT NOT NULL, host TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '', visits INTEGER NOT NULL DEFAULT 0, typed INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS por_data ON urls (last); CREATE INDEX IF NOT EXISTS por_site ON urls (host);`);
  db.prepare('DELETE FROM urls WHERE url IN (SELECT url FROM urls ORDER BY last DESC LIMIT -1 OFFSET ?)').run(LIMIT);

  const q = {
    visit: db.prepare(`INSERT INTO urls (url, origin, host, visits, typed, last) VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT (url) DO UPDATE SET visits = visits + 1, typed = typed + excluded.typed, last = excluded.last`),
    title: db.prepare('UPDATE urls SET title = ? WHERE url = ?'),
    icon: db.prepare('UPDATE urls SET icon = ? WHERE url = ?'),
    hosts: db.prepare(`SELECT host, SUM(visits) AS visits, SUM(${SCORE}) AS score FROM urls WHERE host LIKE :like ESCAPE '\\'
      GROUP BY host ORDER BY score DESC LIMIT 1`),
    origin: db.prepare('SELECT origin FROM urls WHERE host = ? GROUP BY origin ORDER BY SUM(visits) DESC LIMIT 1'),
    match: db.prepare(`SELECT url, title, icon FROM urls WHERE url LIKE :like ESCAPE '\\' OR title LIKE :like ESCAPE '\\'
      ORDER BY ${SCORE} DESC LIMIT 5`),
    top: db.prepare(`SELECT origin AS url, host AS title, MAX(icon) AS icon, SUM(${SCORE}) AS score FROM urls GROUP BY host ORDER BY score DESC LIMIT 8`),
    list: db.prepare(`SELECT url, title, icon, last FROM urls WHERE (url LIKE :like ESCAPE '\\' OR title LIKE :like ESCAPE '\\')
      AND last >= :since AND (:host = '' OR host = :host) ORDER BY last DESC LIMIT 200 OFFSET :skip`),
    sites: db.prepare(`SELECT host, MAX(icon) AS icon, COUNT(*) AS pages, SUM(visits) AS visits, MAX(last) AS last FROM urls
      WHERE host LIKE :like ESCAPE '\\' AND last >= :since GROUP BY host ORDER BY visits DESC LIMIT 200 OFFSET :skip`),
    removeSite: db.prepare('DELETE FROM urls WHERE host = ?'),
    removeSince: db.prepare('DELETE FROM urls WHERE last >= ?'),
    removeBefore: db.prepare('DELETE FROM urls WHERE last < ?'),
    remove: db.prepare('DELETE FROM urls WHERE url = ?'),
  };
  const clean = (u) => { const x = new URL(u); x.username = ''; x.password = ''; x.hash = ''; return x; };
  const esc = (t) => t.replace(/[\\%_]/g, '\\$&');

  // Disco cheio ou com defeito: a visita não fica guardada, mas a navegação continua.
  const safe = (fn) => (...a) => { try { fn(...a); } catch (e) { console.error('Histórico:', e.message); } };

  return {
    visit: safe((url, typed) => { const u = clean(url); q.visit.run(u.href, u.origin, u.host.replace(/^www\./, ''), typed ? 1 : 0, Date.now()); }),
    title: safe((url, title) => { q.title.run(title.slice(0, 300), clean(url).href); }),
    icon: safe((url, icon) => { q.icon.run(icon, clean(url).href); }),
    // Site mais visitado que começa com o texto digitado.
    complete(text) {
      const t = text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
      if (!t || /[\s/?#]/.test(t)) return null;
      const row = q.hosts.get({ like: esc(t) + '%', now: Date.now() });
      return row ? { host: row.host, visits: row.visits, origin: q.origin.get(row.host).origin } : null;
    },
    originOf(host) { return q.origin.get(host.replace(/^www\./, ''))?.origin; },
    match(text) { return q.match.all({ like: `%${esc(text.trim())}%`, now: Date.now() }); },
    top() { return q.top.all({ now: Date.now() }); },
    list({ text = '', since = 0, host = '', skip = 0 }) { return q.list.all({ like: `%${esc(text.trim())}%`, since, host, skip }); },
    sites({ text = '', since = 0, skip = 0 }) { return q.sites.all({ like: `%${esc(text.trim())}%`, since, skip }); },
    removeSite(host) { q.removeSite.run(host); },
    removeSince(time) { q.removeSince.run(time); },
    removeBefore(time) { q.removeBefore.run(time); },
    remove(url) { q.remove.run(url); },
    clear() { db.exec('DELETE FROM urls; PRAGMA wal_checkpoint(TRUNCATE); VACUUM;'); },
    close() { db.close(); },
  };
}
module.exports = { openHistory };
