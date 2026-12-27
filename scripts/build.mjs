// Assembles dist/ (what the worker serves) from web-app/ and static-data/.
import { cp, rm, access, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);

await rm(dist, { recursive: true, force: true });
await cp(new URL('web-app/', root), dist, { recursive: true });
await cp(new URL('static-data/', root), new URL('static-data/', dist), { recursive: true });

try {
  await access(new URL('static-data/stops.json', dist));
} catch {
  console.warn('No static-data/stops.json yet: search by name is off, 5-digit stop codes still work. Run `npm run stops`.');
}

// The food list is too big to send to a phone whole, so cut it into squares of about 1 km.
// web-app/food.js works out which squares it needs.
const whole = new URL('static-data/food.json', dist);
const squares = new Map();
for (const place of JSON.parse(await readFile(whole, 'utf8'))) {
  const id = `${Math.floor(place[3] * 100)}_${Math.floor(place[4] * 100)}`;
  if (!squares.has(id)) squares.set(id, []);
  squares.get(id).push(place);
}
await mkdir(new URL('static-data/food/', dist));
await Promise.all([...squares].map(([id, places]) => writeFile(new URL(`static-data/food/${id}.json`, dist), JSON.stringify(places))));
await rm(whole);
