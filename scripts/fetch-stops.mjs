// Downloads every bus stop and bus route from LTA DataMall into static-data/stops.json and routes.json.
// Reads the key from the LTA_ACCOUNT_KEY environment variable only.
import { mkdir, writeFile } from 'node:fs/promises';

const key = process.env.LTA_ACCOUNT_KEY;
if (!key) {
  console.error('Set LTA_ACCOUNT_KEY in your shell first (see README.md).');
  process.exit(1);
}

const PAGE = 500; // DataMall returns at most 500 records per call

async function all(name) {
  const rows = [];
  for (let skip = 0; ; skip += PAGE) {
    const res = await fetch(`https://datamall2.mytransport.sg/ltaodataservice/${name}?$skip=${skip}`, {
      headers: { AccountKey: key, accept: 'application/json' },
    });
    if (!res.ok) {
      console.error(`LTA answered ${res.status}. ${res.status === 401 ? 'Check the key.' : 'Try again shortly.'} The existing files were left alone.`);
      process.exit(1);
    }
    const { value } = await res.json();
    rows.push(...value);
    if (value.length < PAGE) break;
  }
  if (!rows.length) {
    console.error(`LTA returned nothing for ${name}, so the existing files were left alone.`);
    process.exit(1);
  }
  return rows;
}

const round = (degrees) => Number(degrees.toFixed(5)); // about 1 m
const stops = (await all('BusStops')).map((s) => [s.BusStopCode, s.Description, s.RoadName, round(s.Latitude), round(s.Longitude)]);

// service -> [direction 1, direction 2], each the stop codes in order. Loop services have one direction.
console.log('Stops done. The routes take longer, about 50 more requests.');
const routes = {};
const calls = (await all('BusRoutes')).sort((a, b) => a.Direction - b.Direction || a.StopSequence - b.StopSequence);
const known = new Set(stops.map(([code]) => code));
for (const { ServiceNo, Direction, BusStopCode } of calls) {
  if (!known.has(BusStopCode)) continue; // the app has no name or position to show for it
  const ways = routes[ServiceNo] ??= {};
  (ways[Direction] ??= []).push(BusStopCode);
}
for (const service of Object.keys(routes)) routes[service] = Object.values(routes[service]);

const dir = new URL('../static-data/', import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('stops.json', dir), JSON.stringify(stops));
await writeFile(new URL('routes.json', dir), JSON.stringify(routes));
console.log(`Saved ${stops.length} stops and ${Object.keys(routes).length} bus services.`);
