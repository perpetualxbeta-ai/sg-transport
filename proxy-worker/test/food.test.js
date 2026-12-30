import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const env = { GOOGLE_MAPS_KEY: 'google-test-key' };
const get = (q, { e = env, headers = { 'Sec-Fetch-Site': 'same-origin' } } = {}) => worker.fetch(new Request(`https://x.test/api/food${q}`, { headers }), e);
const HERE = '?lat=1.3007&lng=103.8561';
const place = (over = {}) => ({
  id: 'abc', displayName: { text: 'Good Noodles' }, location: { latitude: 1.3, longitude: 103.85 },
  businessStatus: 'OPERATIONAL', rating: 4.5, userRatingCount: 120, ...over,
});

let google;
beforeEach(() => {
  mock.method(console, 'error', () => {});
  google = mock.method(globalThis, 'fetch', async () => Response.json({ places: [place()] }));
});
afterEach(() => mock.reset());

test('makes no billed call for a bad location, another website or a missing key', async () => {
  for (const q of ['', '?lat=1.3', '?lat=x&lng=103.8', '?lat=51.5&lng=0.1', '?lat=1.3&lng=']) assert.equal((await get(q)).status, 400);
  for (const headers of [{}, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'none' }]) {
    assert.equal((await get(HERE, { headers })).status, 403);
  }
  assert.equal((await (await get(HERE, { e: {} })).json()).error, 'missing_google_key');
  assert.equal(google.mock.callCount(), 0);
});

test('sends the key to Google and never to the browser', async () => {
  const res = await get(HERE);
  assert.equal(google.mock.calls[0].arguments[1].headers['X-Goog-Api-Key'], 'google-test-key');
  const text = await res.text() + JSON.stringify([...res.headers]);
  assert.ok(text.includes('Good Noodles') && !text.includes('google-test-key'));
});

test("keeps nothing, as Google's terms require", async () => {
  assert.equal((await get(HERE)).headers.get('Cache-Control'), 'no-store');
  await get(HERE);
  assert.equal(google.mock.callCount(), 2);
});

test('tells the daily limit, a rejected key and an outage apart', async () => {
  const cases = [
    [429, {}, 'google_limit'],
    [403, {}, 'google_rejected_key'],
    [400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 'google_rejected_key'],
    [400, {}, 'google_unavailable'],
    [503, {}, 'google_unavailable'],
  ];
  for (const [status, body, expected] of cases) {
    google.mock.mockImplementation(async () => Response.json(body, { status }));
    assert.equal((await (await get(HERE)).json()).error, expected);
  }
  google.mock.mockImplementation(async () => { throw new Error('down'); });
  assert.equal((await (await get(HERE)).json()).error, 'google_unavailable');
});

test('copes with unrated and empty results, and drops closed places', async () => {
  google.mock.mockImplementation(async () => Response.json({ places: [
    place({ rating: undefined, userRatingCount: undefined }), place({ businessStatus: 'CLOSED_PERMANENTLY' }),
  ] }));
  const { places } = await (await get(HERE)).json();
  assert.equal(places.length, 1);
  assert.equal(places[0].rating, null);
  assert.deepEqual(places[0].reviews, []);
  google.mock.mockImplementation(async () => Response.json({}));
  assert.deepEqual((await (await get(HERE)).json()).places, []);
});
