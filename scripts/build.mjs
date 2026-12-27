// Assembles dist/ (what the worker serves) from web-app/ and static-data/.
import { cp, rm, access } from 'node:fs/promises';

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
