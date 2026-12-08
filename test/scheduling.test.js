import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { merge, overlappingWindows } from '../frontend/src/scheduling.js';

test('merges overlapping and adjacent windows without modifying the input', () => {
  const windows = [[30, 45], [10, 20], [15, 30], [60, 75]];
  assert.deepEqual(merge(windows), [[10, 45], [60, 75]]);
  assert.deepEqual(windows, [[30, 45], [10, 20], [15, 30], [60, 75]]);
});

test('finds exact overlap segments for multiple people', () => {
  const guests = [
    { name: 'Alex', windows: [[15, 60], [45, 100]] },
    { name: 'Sam', windows: [[30, 75]] },
    { name: 'Jo', windows: [] },
  ];
  assert.deepEqual(overlappingWindows(guests).map(({ start, end, people }) => ({
    start, end, people: people.map(person => person.name).sort(),
  })), [
    { start: 15, end: 30, people: ['Alex'] },
    { start: 30, end: 75, people: ['Alex', 'Sam'] },
    { start: 75, end: 100, people: ['Alex'] },
  ]);
});

test('local times round-trip to the same instant in different timezones', () => {
  const script = `
    import { localInput, localTime } from './frontend/src/scheduling.js';
    const start = Date.UTC(2027, 0, 1, 16, 15);
    const end = Date.UTC(2027, 0, 1, 18, 45);
    const from = localInput(start), until = localInput(end);
    process.stdout.write(JSON.stringify({ from, until, start: localTime(from), end: localTime(until),
      gap: Number.isNaN(localTime('2027-03-14T02:30')) }));
  `;
  function inZone(zone) {
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: new URL('../', import.meta.url), env: { ...process.env, TZ: zone }, encoding: 'utf8',
    }));
  }
  const sofia = inZone('Europe/Sofia');
  const newYork = inZone('America/New_York');
  assert.deepEqual([sofia.from, sofia.until], ['2027-01-01T18:15', '2027-01-01T20:45']);
  assert.deepEqual([newYork.from, newYork.until], ['2027-01-01T11:15', '2027-01-01T13:45']);
  assert.equal(sofia.start, newYork.start);
  assert.equal(sofia.end, newYork.end);
  assert.equal(newYork.gap, true);
});
