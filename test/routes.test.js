import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { busesFor, rides, ridesNearby, servicesLike, stopsNear, wayOf } from '../web-app/routes.js';

const load = async (file) => JSON.parse(await readFile(new URL(`../static-data/${file}`, import.meta.url), 'utf8'));
const reach = (...codes) => new Map(codes.map((c) => [c, 0]));
const due = (service, destination, visit, eta = 1) => ({ service, destination, visit, buses: [{ eta }] });

test('only buses heading towards the destination count', () => {
  const routes = { 1: [['A', 'B', 'C'], ['C', 'B', 'A']], 2: [['C', 'B', 'A']], 3: [['B', 'D']] };
  const found = rides(routes, 'B', reach('C'));
  assert.deepEqual(found.map((r) => [r.service, r.way, r.alight, r.count]), [['1', 0, 'C', 1]]);
  assert.deepEqual(busesFor(found[0], routes, [due('1', 'C', 1), due('1', 'A', 1, 2)]).map((b) => b.eta), [1]);
});

test('a bus that ends before the stop to get off at is left out', () => {
  const routes = { 1: [['A', 'B', 'C', 'D']] };
  const [ride] = rides(routes, 'A', reach('D'));
  assert.equal(busesFor(ride, routes, [due('1', 'C', 1)]).length, 0);
  assert.equal(busesFor(ride, routes, [due('1', 'D', 1)]).length, 1);
});

test('a bus ending somewhere the saved routes lack counts only if it can go one way', () => {
  const routes = { 1: [['A', 'B', 'C']], 2: [['A', 'B', 'C'], ['C', 'B', 'A']] };
  const [one, two] = rides(routes, 'B', reach('C'));
  assert.equal(busesFor(one, routes, [due('1', 'NEW', 1)]).length, 1);
  assert.equal(busesFor(two, routes, [due('2', 'NEW', 1)]).length, 0);
});

test('a loop that calls twice uses the visit with the shorter ride', () => {
  const routes = { 1: [['T', 'X', 'P', 'Q', 'X', 'R', 'T']] };
  const [ride] = rides(routes, 'X', reach('R'));
  assert.deepEqual([ride.visit, ride.count], [2, 1]);
  assert.deepEqual(busesFor(ride, routes, [due('1', 'T', 1, 1), due('1', 'T', 2, 2)]).map((b) => b.eta), [2]);
});

test('a loop can be boarded where it starts, but not ridden past its end', () => {
  const routes = { 1: [['T', 'P', 'Q', 'T']] };
  const [ride] = rides(routes, 'T', reach('Q'));
  assert.equal(ride.count, 2);
  assert.equal(busesFor(ride, routes, [due('1', 'T', 1)]).length, 1);
  assert.deepEqual(rides(routes, 'Q', reach('P')), []);
});

test('it gets off nearer the destination unless that takes much longer', () => {
  const routes = { 1: [['A', 'B', 'C', ...Array(30).fill('X'), 'D']] };
  assert.equal(rides(routes, 'A', new Map([['B', 400], ['C', 100], ['D', 0]]))[0].alight, 'C');
});

test('stops nearby offer only what the chosen stop lacks', () => {
  const at = (code, lat) => ({ code, lat, lng: 103.8 });
  const stops = [at('A', 1.3), at('B', 1.301), at('FAR', 1.31)];
  const routes = { 1: [['A', 'B', 'Z']], 2: [['B', 'Z']], 3: [['FAR', 'Z']] };
  const own = rides(routes, 'A', reach('Z'));
  const near = ridesNearby(routes, stops, stops[0], reach('Z'), own);
  assert.deepEqual(near.map((s) => [s.code, s.services]), [['B', ['2']]]);
});

test('the saved routes fit the saved stops, and bus 15 goes from stop 83139 to Pasir Ris', async () => {
  const [routes, rows] = await Promise.all([load('routes.json'), load('stops.json')]);
  const stops = rows.map(([code, , , lat, lng]) => ({ code, lat, lng }));
  const known = new Set(stops.map((s) => s.code));
  assert.deepEqual(Object.values(routes).flat(2).filter((code) => !known.has(code)), []);
  const [, , exits] = (await load('stations.json')).find(([name]) => name === 'Pasir Ris');
  const ride = rides(routes, '83139', stopsNear(stops, { points: exits })).find((r) => r.service === '15');
  assert.ok(ride && ride.metres <= 500);
});

test('the direction of a live bus comes from where it ends', () => {
  const ways = [['A', 'B', 'C', 'D'], ['D', 'C', 'B', 'A']];
  assert.equal(wayOf(ways, 'B', 'D'), 0);
  assert.equal(wayOf(ways, 'B', 'A'), 1);
  assert.equal(wayOf(ways, 'B', 'C'), 0); // a short trip
  assert.equal(wayOf(ways, 'B', 'NEW'), null);
  assert.equal(wayOf([['T', 'P', 'T']], 'T', 'T'), 0);
});

test('typing a bus number lists the exact one first, with each direction', () => {
  const routes = { 150: [['A']], 15: [['A'], ['B']], '15A': [['A']], 2: [['A']] };
  assert.deepEqual(servicesLike(routes, '15').map((r) => `${r.service}/${r.way}`), ['15/0', '15/1', '15A/0', '150/0']);
  assert.deepEqual(servicesLike(routes, '15a').map((r) => r.service), ['15A']);
});
