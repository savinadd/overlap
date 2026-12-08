import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeCalendar } from './calendar.js';

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 3_000_000) throw Object.assign(new Error('Request is too large.'), { status: 413 });
  }
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch {
    throw Object.assign(new Error('Invalid request.'), { status: 400 });
  }
}

const eventPath = /^\/event\/([a-f0-9-]{36})$/;
const apiPath = /^\/api\/events\/([a-f0-9-]{36})(\/join|\/availability|\/image|\/manage|\/manage\/final|\/calendar|\/reactions)?$/;
const label = (value, limit) => typeof value === 'string' && value.trim().length <= limit && value.trim();
const detail = (value, limit) => typeof value === 'string' && value.trim().length <= limit;
const emojis = ['🎉', '❤️', '🙌', '😍', '🥳'];
const minute = 60_000;

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function createHandler(db) {
  return async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/health') {
      await db.prepare('SELECT 1').get();
      return json(res, 200, { ok: true });
    }
    const bundledAsset = /^\/assets\/([A-Za-z0-9_-]+\.(js|css|png))$/.exec(path);
    const asset = bundledAsset
      ? ['assets/' + bundledAsset[1], { js: 'text/javascript', css: 'text/css', png: 'image/png' }[bundledAsset[2]]]
      : (path === '/' || eventPath.test(path) ? ['index.html', 'text/html'] : null);
    if (req.method === 'GET' && Array.isArray(asset)) {
      let content;
      try { content = readFileSync(new URL('../dist/' + asset[0], import.meta.url)); }
      catch (error) {
        if (error.code === 'ENOENT') return json(res, 404, { error: 'Asset not found. Run npm run build before starting the server.' });
        throw error;
      }
      res.writeHead(200, {
        'Content-Type': asset[1] + '; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(content);
    }
    if (req.method === 'POST' && path === '/api/events') {
      const { title, start, end, duration = 0, image = null, creatorName, location = '', note = '' } = await body(req);
      if (!label(title, 100) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start < 0 || end > 253402300799999 || end <= start
          || !Number.isInteger(duration) || duration < 0 || duration > 1440 || duration * minute > end - start) {
        return json(res, 400, { error: 'Enter a title and an end time after the start time.' });
      }
      if (creatorName !== undefined && !label(creatorName, 60)) return json(res, 400, { error: 'Enter your name.' });
      if (!detail(location, 200) || !detail(note, 500)) return json(res, 400, { error: 'Keep the place under 200 characters and the note under 500.' });
      let picture = null;
      if (image !== null) {
        if (typeof image !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image)) {
          return json(res, 400, { error: 'Choose a valid JPG, PNG, or WebP image.' });
        }
        picture = Buffer.from(image, 'base64');
        if (picture.length > 2_000_000 || !imageType(picture)) {
          return json(res, 400, { error: 'Choose a JPG, PNG, or WebP image under 2 MB.' });
        }
      }
      const id = randomUUID();
      const ownerToken = creatorName ? randomBytes(32).toString('base64url') : null;
      const ownerHash = ownerToken ? createHash('sha256').update(ownerToken).digest('hex') : null;
      const creator = creatorName ? { id: randomUUID(), token: randomUUID() } : null;
      const statements = [[
        'INSERT INTO events (id, title, start, end, duration, image, owner_hash, owner_guest_id, location, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, title.trim(), start, end, duration, picture, ownerHash, creator?.id ?? null, location.trim(), note.trim()],
      ]];
      if (creator) statements.push(['INSERT INTO guests (id, event_id, name, token) VALUES (?, ?, ?, ?)', [creator.id, id, creatorName.trim(), creator.token]]);
      await db.batch(statements);
      return json(res, 201, { id, ...(creator ? { ownerToken, creator } : {}) });
    }
    const match = apiPath.exec(path);
    const event = match && await db.prepare('SELECT id, title, start, end, duration, final_start, final_end, location, note, owner_guest_id, CASE WHEN image IS NOT NULL THEN 1 ELSE 0 END AS has_image FROM events WHERE id = ?').get(match[1]);
    if (!event) return json(res, 404, { error: 'Event not found.' });
    if (match[2] === '/calendar' && req.method === 'GET') {
      if (event.final_start === null) return json(res, 404, { error: 'A final time has not been chosen yet.' });
      const calendar = makeCalendar(event);
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="overlap-event.ics"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(calendar);
    }
    if (match[2] === '/manage' || match[2] === '/manage/final') {
      const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
      const owner = await db.prepare('SELECT owner_hash, owner_guest_id FROM events WHERE id = ?').get(event.id);
      const hash = token && createHash('sha256').update(token).digest();
      if (!owner.owner_hash || !hash || !timingSafeEqual(hash, Buffer.from(owner.owner_hash, 'hex'))) {
        return json(res, 403, { error: 'This management link is not valid.' });
      }
      if (match[2] === '/manage/final') {
        if (req.method !== 'PUT') return json(res, 404, { error: 'Page not found.' });
        const { start, end } = await body(req);
        if (!(start === null && end === null) && (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start < event.start || end > event.end || end <= start)) {
          return json(res, 400, { error: 'Choose a valid final time within the event window.' });
        }
        const statements = [];
        if (start !== event.final_start || end !== event.final_end) statements.push(['DELETE FROM reactions WHERE event_id = ?', [event.id]]);
        statements.push(['UPDATE events SET final_start = ?, final_end = ? WHERE id = ?', [start, end, event.id]]);
        await db.batch(statements);
        return json(res, 200, { saved: true });
      }
      if (req.method === 'GET') {
        const creator = await db.prepare('SELECT id, token FROM guests WHERE id = ? AND event_id = ?').get(owner.owner_guest_id, event.id);
        return json(res, 200, { creator });
      }
      if (req.method === 'PUT') {
        const { title, start, end, location = event.location, note = event.note } = await body(req);
        if (!label(title, 100) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
            || start < 0 || end > 253402300799999 || end <= start || event.duration * minute > end - start) {
          return json(res, 400, { error: 'Enter a title and an end time after the start time.' });
        }
        if (!detail(location, 200) || !detail(note, 500)) return json(res, 400, { error: 'Keep the place under 200 characters and the note under 500.' });
        const guests = await db.prepare('SELECT windows FROM guests WHERE event_id = ?').all(event.id);
        if (guests.some(guest => JSON.parse(guest.windows).some(([from, until]) => from < start || until > end))) {
          return json(res, 400, { error: 'The new event window must include everyone’s saved free times.' });
        }
        if (event.final_start !== null && (event.final_start < start || event.final_end > end)) {
          return json(res, 400, { error: 'The event window must include the chosen final time.' });
        }
        await db.prepare('UPDATE events SET title = ?, start = ?, end = ?, location = ?, note = ? WHERE id = ?').run(title.trim(), start, end, location.trim(), note.trim(), event.id);
        return json(res, 200, { saved: true });
      }
      if (req.method === 'DELETE') {
        await db.batch([
          ['DELETE FROM reactions WHERE event_id = ?', [event.id]],
          ['DELETE FROM guests WHERE event_id = ?', [event.id]],
          ['DELETE FROM events WHERE id = ?', [event.id]],
        ]);
        return json(res, 200, { deleted: true });
      }
      return json(res, 404, { error: 'Page not found.' });
    }
    if (req.method === 'GET' && match[2] === '/image') {
      const image = (await db.prepare('SELECT image FROM events WHERE id = ?').get(event.id)).image;
      if (!image) return json(res, 404, { error: 'Image not found.' });
      const bytes = Buffer.from(image);
      res.writeHead(200, { 'Content-Type': imageType(bytes), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' });
      return res.end(bytes);
    }
    if (req.method === 'GET' && !match[2]) {
      const guests = (await db.prepare('SELECT id, name, windows FROM guests WHERE event_id = ? ORDER BY rowid')
        .all(event.id)).map(guest => ({ ...guest, windows: JSON.parse(guest.windows) }));
      const reactions = await db.prepare('SELECT guest_id, emoji FROM reactions WHERE event_id = ? ORDER BY guest_id, emoji').all(event.id);
      const { owner_guest_id, ...publicEvent } = event;
      const host = guests.find(guest => guest.id === owner_guest_id)?.name ?? null;
      return json(res, 200, { ...publicEvent, host, guests, reactions });
    }
    if (req.method === 'PUT' && match[2] === '/reactions') {
      const { emoji, active } = await body(req);
      if (!emojis.includes(emoji) || typeof active !== 'boolean') return json(res, 400, { error: 'Choose a valid reaction.' });
      if (event.final_start === null) return json(res, 400, { error: 'Choose a final time first.' });
      const guest = await db.prepare('SELECT id FROM guests WHERE event_id = ? AND token = ?')
        .get(event.id, req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      if (!guest) return json(res, 403, { error: 'Join the event to react.' });
      if (active) await db.prepare('INSERT OR IGNORE INTO reactions (event_id, guest_id, emoji) VALUES (?, ?, ?)').run(event.id, guest.id, emoji);
      else await db.prepare('DELETE FROM reactions WHERE event_id = ? AND guest_id = ? AND emoji = ?').run(event.id, guest.id, emoji);
      return json(res, 200, { saved: true });
    }
    if (req.method === 'POST' && match[2] === '/join') {
      const { name } = await body(req);
      if (!label(name, 60)) return json(res, 400, { error: 'Enter your name.' });
      const id = randomUUID();
      const token = randomUUID();
      await db.prepare('INSERT INTO guests (id, event_id, name, token) VALUES (?, ?, ?, ?)').run(id, event.id, name.trim(), token);
      return json(res, 201, { id, token });
    }
    if (req.method === 'PUT' && match[2] === '/availability') {
      const { windows } = await body(req);
      if (!Array.isArray(windows) || windows.length > 200 || windows.some(window =>
        !Array.isArray(window) || window.length !== 2 || !window.every(Number.isSafeInteger)
        || window[0] < event.start || window[1] > event.end || window[0] >= window[1])) {
        return json(res, 400, { error: 'Use up to 200 free times within the event dates, with an end after the start.' });
      }
      const result = await db.prepare('UPDATE guests SET windows = ? WHERE event_id = ? AND token = ?')
        .run(JSON.stringify(windows), event.id, req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      if (!result.changes) return json(res, 403, { error: 'Your editing session could not be found.' });
      return json(res, 200, { saved: true });
    }
    return json(res, 404, { error: 'Page not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    return json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong.' });
  }
  };
}
