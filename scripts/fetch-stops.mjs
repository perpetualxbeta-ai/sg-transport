// Downloads every bus stop from LTA DataMall into static-data/stops.json.
// Reads the key from the LTA_ACCOUNT_KEY environment variable only.
import { mkdir, writeFile } from 'node:fs/promises';

const key = process.env.LTA_ACCOUNT_KEY;
if (!key) {
  console.error('Set LTA_ACCOUNT_KEY in your shell first (see README.md).');
  process.exit(1);
}

const PAGE = 500; // DataMall returns at most 500 records per call
const stops = [];
for (let skip = 0; ; skip += PAGE) {
  const res = await fetch(`https://datamall2.mytransport.sg/ltaodataservice/BusStops?$skip=${skip}`, {
    headers: { AccountKey: key, accept: 'application/json' },
  });
  if (!res.ok) {
    console.error(`LTA answered ${res.status}. ${res.status === 401 ? 'Check the key.' : 'Try again shortly.'}`);
    process.exit(1);
  }
  const { value } = await res.json();
  for (const s of value) stops.push([s.BusStopCode, s.Description, s.RoadName, s.Latitude, s.Longitude]);
  if (value.length < PAGE) break;
}
if (!stops.length) {
  console.error('LTA returned no stops, so the existing file was left alone.');
  process.exit(1);
}

const dir = new URL('../static-data/', import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('stops.json', dir), JSON.stringify(stops));
console.log(`Saved ${stops.length} stops.`);
