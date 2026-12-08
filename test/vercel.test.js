import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import handler from '../api/handler.js';

test('the Vercel API rewrite handles the event flow', { skip: !process.env.OVERLAP_TEST_DATABASE_URL }, async (t) => {
  process.env.DATABASE_URL = process.env.OVERLAP_TEST_DATABASE_URL;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    req.url = '/api/handler?route=' + encodeURIComponent(path.replace(/^\/api\//, ''));
    handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const send = (path, method = 'GET', data, token) => fetch(base + path, {
    method,
    headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const response = await send('/events', 'POST', { title: 'Vercel route test', start: 1000000, end: 2000000, creatorName: 'Tester' });
  assert.equal(response.status, 201);
  const { id, ownerToken } = await response.json();
  const event = await send(`/events/${id}`);
  assert.equal(event.status, 200);
  assert.equal((await event.json()).title, 'Vercel route test');
  assert.equal((await send(`/events/${id}/manage/final`, 'PUT', { start: 1100000, end: 1900000 }, ownerToken)).status, 200);
  assert.equal((await send(`/events/${id}/calendar`)).status, 200);
  assert.equal((await send(`/events/${id}/manage`, 'DELETE', undefined, ownerToken)).status, 200);
});
