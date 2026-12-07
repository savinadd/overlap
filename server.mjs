import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dbPath = process.env.DB_PATH
  ? resolve(process.env.DB_PATH)
  : fileURLToPath(new URL('./data/app.sqlite', import.meta.url));
mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, start INTEGER NOT NULL,
    end INTEGER NOT NULL, duration INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS guests (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
    name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, windows TEXT NOT NULL DEFAULT '[]'
  );
`);

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 30000) throw Object.assign(new Error('Request is too large.'), { status: 413 });
  }
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch {
    throw Object.assign(new Error('Invalid request.'), { status: 400 });
  }
}

const assets = {
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const eventPath = /^\/event\/([a-f0-9-]{36})$/;
const apiPath = /^\/api\/events\/([a-f0-9-]{36})(\/join|\/availability)?$/;
const label = (value, limit) => typeof value === 'string' && value.trim().length <= limit && value.trim();
const minute = 60_000;

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/health') {
      db.prepare('SELECT 1').get();
      return json(res, 200, { ok: true });
    }
    const asset = assets[path] || (path === '/' || eventPath.test(path) ? ['index.html', 'text/html'] : null);
    if (req.method === 'GET' && Array.isArray(asset)) {
      res.writeHead(200, {
        'Content-Type': asset[1] + '; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'; base-uri 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(readFileSync(new URL('./public/' + asset[0], import.meta.url)));
    }
    if (req.method === 'POST' && path === '/api/events') {
      const { title, start, end, duration = 0 } = await body(req);
      if (!label(title, 100) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start < 0 || end > 253402300799999 || end <= start
          || !Number.isInteger(duration) || duration < 0 || duration > 1440 || duration * minute > end - start) {
        return json(res, 400, { error: 'Enter a title and an end time after the start time.' });
      }
      const id = randomUUID();
      db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?)').run(id, title.trim(), start, end, duration);
      return json(res, 201, { id });
    }
    const match = apiPath.exec(path);
    const event = match && db.prepare('SELECT * FROM events WHERE id = ?').get(match[1]);
    if (!event) return json(res, 404, { error: 'Event not found.' });
    if (req.method === 'GET' && !match[2]) {
      const guests = db.prepare('SELECT id, name, windows FROM guests WHERE event_id = ? ORDER BY rowid')
        .all(event.id).map(guest => ({ ...guest, windows: JSON.parse(guest.windows) }));
      return json(res, 200, { ...event, guests });
    }
    if (req.method === 'POST' && match[2] === '/join') {
      const { name } = await body(req);
      if (!label(name, 60)) return json(res, 400, { error: 'Enter your name.' });
      const id = randomUUID();
      const token = randomUUID();
      db.prepare('INSERT INTO guests (id, event_id, name, token) VALUES (?, ?, ?, ?)').run(id, event.id, name.trim(), token);
      return json(res, 201, { id, token });
    }
    if (req.method === 'PUT' && match[2] === '/availability') {
      const { windows } = await body(req);
      if (!Array.isArray(windows) || windows.length > 200 || windows.some(window =>
        !Array.isArray(window) || window.length !== 2 || !window.every(Number.isSafeInteger)
        || window[0] < event.start || window[1] > event.end || window[0] >= window[1])) {
        return json(res, 400, { error: 'Use up to 200 free times within the event dates, with an end after the start.' });
      }
      const result = db.prepare('UPDATE guests SET windows = ? WHERE event_id = ? AND token = ?')
        .run(JSON.stringify(windows), event.id, req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      if (!result.changes) return json(res, 403, { error: 'Your editing session could not be found.' });
      return json(res, 200, { saved: true });
    }
    return json(res, 404, { error: 'Page not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    return json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong.' });
  }
});

server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log(`Overlap listening on port ${server.address().port}`);
});

function shutdown() {
  server.close(() => db.close());
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
