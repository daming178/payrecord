// 記帳本 SQLite 伺服器：node server.js（需要 Node.js 22.13 以上，內建 node:sqlite）
// 開啟 http://localhost:3000 使用，資料存在 data/ledger.db
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DIR = __dirname;
const DB_FILE = process.env.DB_FILE || path.join(DIR, 'data', 'ledger.db');

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS entries (
    id   TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('in','out')),
    cat  TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    amt  REAL NOT NULL CHECK (amt >= 0),
    date TEXT NOT NULL,
    ts   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS entries_date ON entries(date);
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const q = {
  list: db.prepare('SELECT id, type, cat, note, amt, date, ts FROM entries ORDER BY date DESC, ts DESC'),
  upsert: db.prepare(`INSERT INTO entries (id, type, cat, note, amt, date, ts) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET type = excluded.type, cat = excluded.cat, note = excluded.note,
    amt = excluded.amt, date = excluded.date, ts = excluded.ts`),
  del: db.prepare('DELETE FROM entries WHERE id = ?'),
  getSet: db.prepare('SELECT key, value FROM settings'),
  putSet: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
};

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function cleanEntry(b) {
  if (!b || typeof b !== 'object') return null;
  const amt = Number(b.amt);
  if (!['in', 'out'].includes(b.type) || !(amt >= 0) || amt > 1e10 || !DATE.test(b.date)) return null;
  return {
    type: b.type,
    cat: String(b.cat || '其他').slice(0, 12),
    note: String(b.note || '').slice(0, 60),
    amt: Math.round(amt * 100) / 100,
    date: b.date,
    ts: Number.isFinite(Number(b.ts)) ? Math.trunc(Number(b.ts)) : Date.now(),
  };
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return send(res, 200, fs.readFileSync(path.join(DIR, 'index.html')), 'text/html; charset=utf-8');
    }
    if (p === '/api/health' && req.method === 'GET') return send(res, 200, { ok: true, store: 'sqlite' });

    if (p === '/api/entries' && req.method === 'GET') return send(res, 200, q.list.all().map(r => ({ ...r })));

    const m = p.match(/^\/api\/entries\/([^/]+)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (!ID.test(id)) return send(res, 400, { error: 'bad id' });
      if (req.method === 'PUT') {
        const e = cleanEntry(await readBody(req));
        if (!e) return send(res, 400, { error: 'bad entry' });
        q.upsert.run(id, e.type, e.cat, e.note, e.amt, e.date, e.ts);
        return send(res, 200, { id, ...e });
      }
      if (req.method === 'DELETE') { q.del.run(id); return send(res, 200, { ok: true }); }
    }

    if (p === '/api/settings') {
      if (req.method === 'GET') {
        const out = {}; for (const r of q.getSet.all()) out[r.key] = JSON.parse(r.value);
        return send(res, 200, out);
      }
      if (req.method === 'PUT') {
        const b = await readBody(req); const budget = Math.round(Number(b.budget));
        if (!(budget > 0 && budget < 1e10)) return send(res, 400, { error: 'bad budget' });
        q.putSet.run('budget', JSON.stringify(budget));
        return send(res, 200, { budget });
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (err) {
    send(res, 400, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`記帳本已啟動：http://localhost:${PORT}`);
  console.log(`SQLite 資料庫：${DB_FILE}`);
});
process.on('SIGINT', () => { db.close(); process.exit(0); });
