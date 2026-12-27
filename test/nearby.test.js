import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { closestStops, far, playNear } from '../web-app/nearby.js';

const load = async (file) => JSON.parse(await readFile(new URL(`../static-data/${file}`, import.meta.url), 'utf8'));
const at = (...points) => ({ points });
const square = [[1.3, 103.8], [1.3, 103.81], [1.31, 103.81], [1.31, 103.8], [1.3, 103.8]];

test('a park is measured to its edge, not its middle', () => {
  const [park] = playNear([['park', 'Big Park', '', 1.305, 103.805, [square]]], at([1.305, 103.799]));
  assert.ok(Math.abs(park.metres - 111) < 2, `${park.metres}`);
  assert.deepEqual([park.lat.toFixed(4), park.lng.toFixed(4)], ['1.3050', '103.8000']);
});

test('inside a park the distance is zero', () => {
  assert.equal(playNear([['park', 'Big Park', '', 1.305, 103.805, [square]]], at([1.302, 103.803]))[0].metres, 0);
});

test('a station uses its closest exit, and far places are left out', () => {
  const rows = [['play', 'Far', '', 1.35, 103.8], ['play', 'Second', '', 1.302, 103.8], ['fitness', 'First', '', 1.3101, 103.8]];
  const found = playNear(rows, at([1.3, 103.8], [1.31, 103.8]));
  assert.deepEqual(found.map((p) => p.name), ['First', 'Second']);
  assert.ok(found[0].metres < 12);
});

test('the saved list has the fitness corner by stop 78201', async () => {
  const [, , , lat, lng] = (await load('stops.json')).find(([code]) => code === '78201');
  const near = playNear(await load('play.json'), at([lat, lng]));
  assert.deepEqual([near[0].kind, near[0].where], ['fitness', 'Blk 226 Pasir Ris Street 21']);
  assert.ok(near[0].metres < 100);
  assert.deepEqual(new Set(near.map((p) => p.kind)), new Set(['park', 'play', 'fitness']));
});

test('the closest stops come nearest first, with distances', async () => {
  const stops = (await load('stops.json')).map(([code, , , lat, lng]) => ({ code, lat, lng }));
  const { lat, lng } = stops.find((s) => s.code === '78201');
  const found = closestStops(stops, [lat, lng], 10);
  assert.equal(found.length, 10);
  assert.deepEqual([found[0].code, found[0].metres], ['78201', 0]);
  assert.ok(found.every((s, i) => !i || s.metres >= found[i - 1].metres));
});

test('distances read as metres, then kilometres', () => {
  assert.deepEqual([0, 123, 994, 996, 1449].map(far), ['10 m', '120 m', '990 m', '1.0 km', '1.4 km']);
});
