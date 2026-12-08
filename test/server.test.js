import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('serves the app and preserves event availability across a restart', { timeout: 15_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'overlap-'));
  let child;
  let exited;
  let base;

  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    const [code, signal] = await exited;
    assert.equal(code, 0, `Server stopped with signal ${signal}`);
  }

  t.after(async () => {
    try { await stop(); } finally { await rm(directory, { recursive: true, force: true }); }
  });

  async function start() {
    child = spawn(process.execPath, ['server.js'], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, PORT: '0', DB_PATH: join(directory, 'nested', 'app.sqlite'), DATABASE_URL: process.env.OVERLAP_TEST_DATABASE_URL || '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    exited = once(child, 'exit');
    let errors = '';
    child.stderr.on('data', chunk => { errors += chunk; });
    base = await new Promise((resolve, reject) => {
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = /Overlap listening on port (\d+)/.exec(output);
        if (match) resolve(`http://127.0.0.1:${match[1]}`);
      });
      child.once('error', reject);
      child.once('exit', () => reject(new Error(`Server exited before startup: ${errors}`)));
    });
  }

  async function request(path, method = 'GET', body, token) {
    return fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  await start();
  assert.deepEqual(await (await request('/health')).json(), { ok: true });
  const page = await request('/');
  assert.equal(page.status, 200);
  const html = await page.text();
  const scripts = [...html.matchAll(/(?:src|href)="(\/assets\/[^" ]+)"/g)].map(match => match[1]);
  assert.ok(scripts.some(path => path.endsWith('.js')));
  assert.ok(scripts.some(path => path.endsWith('.css')));
  for (const path of scripts) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith(path.endsWith('.js') ? 'text/javascript' : 'text/css'));
    assert.ok((await response.text()).length > 0);
  }
  assert.equal((await request('/assets/missing.js')).status, 404);

  const startTime = Date.UTC(2027, 0, 1, 18, 15);
  const endTime = Date.UTC(2027, 0, 1, 20, 45);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aQAAAABJRU5ErkJggg==', 'base64');
  assert.equal((await request('/api/events', 'POST', { title: 'Dinner', start: startTime, end: endTime, image: 'bm90IGFuIGltYWdl' })).status, 400);
  assert.equal((await request('/api/events', 'POST', { title: 'Dinner', start: endTime, end: startTime })).status, 400);
  const created = await request('/api/events', 'POST', { title: 'Dinner', start: startTime, end: endTime, image: png.toString('base64'), creatorName: 'Alex', location: 'Central Park, Sofia', note: 'Bring snacks' });
  assert.equal(created.status, 201);
  const { id, ownerToken, creator } = await created.json();
  const path = `/api/events/${id}`;
  assert.ok(ownerToken);
  assert.equal((await request(path + '/manage', 'GET')).status, 403);
  assert.equal((await request(path + '/manage', 'PUT', { title: 'Hijacked', start: startTime, end: endTime }, 'invalid')).status, 403);
  assert.deepEqual(await (await request(path + '/manage', 'GET', undefined, ownerToken)).json(), { creator });
  assert.equal((await request(`/event/${id}`)).status, 200);
  const joined = await request(path + '/join', 'POST', { name: 'Sam' });
  assert.equal(joined.status, 201);
  const guest = await joined.json();
  const windows = [[startTime, endTime]];
  assert.equal((await request(path + '/availability', 'PUT', { windows }, 'invalid')).status, 403);
  assert.equal((await request(path + '/availability', 'PUT', { windows: [[startTime - 1, endTime]] }, guest.token)).status, 400);
  assert.equal((await request(path + '/availability', 'PUT', { windows }, guest.token)).status, 200);
  assert.equal((await request(path + '/calendar')).status, 404);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '🎉', active: true }, guest.token)).status, 400);
  assert.equal((await request(path + '/manage/final', 'PUT', { start: startTime, end: endTime }, 'invalid')).status, 403);
  assert.equal((await request(path + '/manage/final', 'PUT', { start: startTime - 1, end: endTime }, ownerToken)).status, 400);
  assert.equal((await request(path + '/manage/final', 'PUT', { start: startTime, end: endTime }, ownerToken)).status, 200);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '🎉', active: true }, 'invalid')).status, 403);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: 'bad', active: true }, guest.token)).status, 400);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '🎉', active: true }, guest.token)).status, 200);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '🎉', active: true }, guest.token)).status, 200);
  assert.equal((await request(path + '/manage', 'PUT', { title: 'Dinner', start: startTime, end: endTime - 1 }, ownerToken)).status, 400);
  assert.equal((await request(path + '/manage', 'PUT', { title: 'Dinner', start: startTime + 1, end: endTime }, ownerToken)).status, 400);
  assert.equal((await request(path + '/manage', 'PUT', { title: 'Brunch', start: startTime, end: endTime + 60_000, location: 'Cafe, Sofia', note: 'Bring friends' }, ownerToken)).status, 200);

  await stop();
  await start();
  const saved = await (await request(path)).json();
  assert.equal(saved.title, 'Brunch');
  assert.equal(saved.host, 'Alex');
  assert.equal(saved.owner_guest_id, undefined);
  assert.equal(saved.location, 'Cafe, Sofia');
  assert.equal(saved.note, 'Bring friends');
  assert.deepEqual(saved.reactions, [{ guest_id: guest.id, emoji: '🎉' }]);
  assert.equal(saved.final_start, startTime);
  assert.equal(saved.final_end, endTime);
  const calendar = await request(path + '/calendar');
  assert.equal(calendar.status, 200);
  assert.ok(calendar.headers.get('content-type').startsWith('text/calendar'));
  const ics = await calendar.text();
  assert.match(ics, /DTSTART:20270101T181500Z\r\n/);
  assert.match(ics, /DTEND:20270101T204500Z\r\n/);
  assert.match(ics, /SUMMARY:Brunch\r\n/);
  assert.match(ics, /LOCATION:Cafe\\, Sofia\r\n/);
  assert.match(ics, /DESCRIPTION:Bring friends\r\n/);
  assert.equal(saved.has_image, 1);
  const image = await request(path + '/image');
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  assert.deepEqual(saved.guests, [{ id: creator.id, name: 'Alex', windows: [] }, { id: guest.id, name: 'Sam', windows }]);
  assert.equal(saved.owner_hash, undefined);
  assert.deepEqual(await (await request(path + '/manage', 'GET', undefined, ownerToken)).json(), { creator });
  assert.equal((await request(path + '/availability', 'PUT', { windows: [] }, guest.token)).status, 200);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '🎉', active: false }, guest.token)).status, 200);
  assert.deepEqual((await (await request(path)).json()).reactions, []);
  assert.equal((await request(path + '/reactions', 'PUT', { emoji: '❤️', active: true }, guest.token)).status, 200);
  assert.equal((await request(path + '/manage/final', 'PUT', { start: null, end: null }, ownerToken)).status, 200);
  assert.deepEqual((await (await request(path)).json()).reactions, []);
  assert.equal((await request(path + '/calendar')).status, 404);
  assert.equal((await request(path + '/manage', 'DELETE', undefined, 'invalid')).status, 403);
  assert.equal((await request(path + '/manage', 'DELETE', undefined, ownerToken)).status, 200);
  assert.equal((await request(path)).status, 404);
});
