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
    child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, PORT: '0', DB_PATH: join(directory, 'nested', 'app.sqlite') },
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
  for (const [path, type] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/style.css', 'text/css']]) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith(type));
    assert.ok((await response.text()).length > 0);
  }

  const startTime = Date.UTC(2027, 0, 1, 18, 15);
  const endTime = Date.UTC(2027, 0, 1, 20, 45);
  assert.equal((await request('/api/events', 'POST', { title: 'Dinner', start: endTime, end: startTime })).status, 400);
  const created = await request('/api/events', 'POST', { title: 'Dinner', start: startTime, end: endTime });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const path = `/api/events/${id}`;
  assert.equal((await request(`/event/${id}`)).status, 200);
  const joined = await request(path + '/join', 'POST', { name: 'Sam' });
  assert.equal(joined.status, 201);
  const guest = await joined.json();
  const windows = [[startTime, endTime]];
  assert.equal((await request(path + '/availability', 'PUT', { windows }, 'invalid')).status, 403);
  assert.equal((await request(path + '/availability', 'PUT', { windows: [[startTime - 1, endTime]] }, guest.token)).status, 400);
  assert.equal((await request(path + '/availability', 'PUT', { windows }, guest.token)).status, 200);

  await stop();
  await start();
  const saved = await (await request(path)).json();
  assert.equal(saved.title, 'Dinner');
  assert.deepEqual(saved.guests, [{ id: guest.id, name: 'Sam', windows }]);
  assert.equal((await request(path + '/availability', 'PUT', { windows: [] }, guest.token)).status, 200);
});
