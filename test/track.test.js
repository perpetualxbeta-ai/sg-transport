import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tracker } from '../web-app/track.js';

const load = async (file) => JSON.parse(await readFile(new URL(`../static-data/${file}`, import.meta.url), 'utf8'));
const STEP = 0.0045; // about 500 m
const street = (...steps) => steps.map((n) => [1.3, 103.8 + n * STEP]);
const spot = (n) => [1.3, 103.8 + n * STEP];
const ride = (track, from, to, step = 0.1) => {
  let place;
  for (let n = from; Math.abs(n - to) > step / 2; n += Math.sign(to - from) * step) place = track.add(spot(n), 10);
  return track.add(spot(to), 10) ?? place;
};

test('the next stop moves on as the bus passes each one', () => {
  const track = tracker(street(0, 1, 2, 3));
  assert.deepEqual([ride(track, 0, 0).next, track.place().at], [0, true]);
  assert.deepEqual([ride(track, 0, 0.5).next, track.place().at], [1, false]);
  assert.ok(Math.abs(track.place().metres - 250) < 5);
  assert.deepEqual([ride(track, 0.5, 1).next, track.place().at], [1, true]);
  assert.equal(ride(track, 1, 1.3).next, 2);
  assert.deepEqual([ride(track, 1.3, 3).next, track.place().at], [3, true]);
});

test('on a road used both ways, the way the bus moves tells which half it is on', () => {
  const there = tracker(street(0, 1, 2, 3, 2, 1, 0));
  assert.equal(ride(there, 1.2, 1.8).next, 2);
  const back = tracker(street(0, 1, 2, 3, 2, 1, 0));
  assert.equal(ride(back, 1.8, 1.2).next, 5);
});

test('a whole loop is followed from its first stop to its last', () => {
  const track = tracker(street(0, 1, 2, 3, 2, 1, 0));
  assert.equal(ride(track, 0, 3).next, 3);
  assert.equal(ride(track, 3, 1.5).next, 5);
  assert.deepEqual([ride(track, 1.5, 0).next, track.place().at], [6, true]);
});

test('at the terminal of a loop, the ride is starting, even if the position is a little out', () => {
  const track = tracker(street(0, 1, 2, 3, 2, 1, 0));
  assert.deepEqual([track.add([1.3002, 103.8], 20).next, track.place().at], [0, true]);
});

test('it catches up after the screen was off for several stops', () => {
  const track = tracker(street(0, 1, 2, 3, 4, 5, 6, 7, 8));
  ride(track, 0, 1.5);
  assert.equal(track.add(spot(6.5), 10).next, 7);
});

test('going the wrong way counts as progress backwards', () => {
  const track = tracker(street(0, 1, 2, 3));
  ride(track, 3, 1.5);
  assert.ok(track.place().progress < -200);
});

test('far from the route it says so', () => {
  const track = tracker(street(0, 1, 2, 3));
  assert.equal(track.add([1.31, 103.805], 10).offRoute, true);
  assert.equal(track.add([1.3005, 103.805], 10).offRoute, false);
});

test('bus 15 is followed stop by stop, both ways', async () => {
  const [routes, rows] = await Promise.all([load('routes.json'), load('stops.json')]);
  const where = new Map(rows.map(([code, , , lat, lng]) => [code, [lat, lng]]));
  for (const codes of routes[15]) {
    const points = codes.map((code) => where.get(code));
    const track = tracker(points);
    const wrong = points.filter((at, i) => track.add(at, 10).next !== i);
    assert.deepEqual(wrong, []);
  }
});
