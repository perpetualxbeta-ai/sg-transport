import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker, { normalise } from '../src/index.js';

const env = { LTA_ACCOUNT_KEY: 'test-key' };
const bus = (over = {}) => ({
  OriginCode: '77009', DestinationCode: '77131', EstimatedArrival: '2026-12-27T09:30:00+08:00',
  Monitored: 1, Latitude: '1.3', Longitude: '103.9', VisitNumber: '1', Load: 'SEA', Feature: 'WAB', Type: 'DD', ...over,
});
const blank = bus({ EstimatedArrival: '', DestinationCode: '', Load: '', Type: '' });
const service = (no, ...b) => ({ ServiceNo: no, Operator: 'SBST', NextBus: b[0] ?? blank, NextBus2: b[1] ?? blank, NextBus3: b[2] ?? blank });
const get = (q, e = env) => worker.fetch(new Request(`https://x.test/api/arrivals${q}`), e);

let upstream;
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  upstream = mock.method(globalThis, 'fetch', async () => Response.json({ Services: [service('15', bus())] }));
});
afterEach(() => mock.reset());

test('rejects bad stop codes without calling LTA', async () => {
  for (const q of ['', '?stop=123', '?stop=abcde', '?stop=831390']) assert.equal((await get(q)).status, 400);
  assert.equal(upstream.mock.callCount(), 0);
});

test('sends the key to LTA and never to the browser', async () => {
  const res = await get('?stop=10001');
  assert.equal(upstream.mock.calls[0].arguments[1].headers.AccountKey, 'test-key');
  const text = await res.text() + JSON.stringify([...res.headers]);
  assert.ok(!text.includes('test-key'));
});

test('caches for 15 seconds, per stop', async () => {
  assert.equal((await get('?stop=10002')).headers.get('X-Cache'), 'MISS');
  mock.timers.tick(14_999);
  assert.equal((await get('?stop=10002')).headers.get('X-Cache'), 'HIT');
  mock.timers.tick(1);
  assert.equal((await get('?stop=10002')).headers.get('X-Cache'), 'MISS');
  await get('?stop=10003');
  assert.equal(upstream.mock.callCount(), 3);
});

test('reports a rejected key, an outage and a missing key; does not cache failures', async () => {
  upstream.mock.mockImplementation(async () => new Response('', { status: 401 }));
  assert.equal((await (await get('?stop=10004')).json()).error, 'lta_rejected_key');
  upstream.mock.mockImplementation(async () => { throw new Error('down'); });
  assert.equal((await (await get('?stop=10004')).json()).error, 'lta_unavailable');
  assert.equal((await (await get('?stop=10004', {})).json()).error, 'missing_key');
  upstream.mock.mockImplementation(async () => Response.json({ Services: [] }));
  assert.equal((await get('?stop=10004')).status, 200);
});

test('says which visit of a loop a bus is on', () => {
  const rows = normalise({ Services: [service('15', bus(), bus({ VisitNumber: '2' }))] });
  assert.deepEqual(rows.map((r) => r.visit), [1, 2]);
});

test('drops blank buses, marks timetable-only times, sorts numerically', () => {
  const rows = normalise({ Services: [service('100', bus()), service('15', bus({ Monitored: 0 })), service('9'), service('15A', bus())] });
  assert.deepEqual(rows.map(r => r.service), ['15', '15A', '100']);
  assert.equal(rows[0].buses.length, 1);
  assert.equal(rows[0].buses[0].live, false);
  assert.equal(rows[0].buses[0].eta, Date.parse('2026-12-27T01:30:00Z'));
});

test('splits a loop service that calls at the stop twice', () => {
  const rows = normalise({ Services: [service('410', bus(), bus({ VisitNumber: '2' }), bus())] });
  assert.deepEqual(rows.map(r => r.buses.length), [2, 1]);
});
