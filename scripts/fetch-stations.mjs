// Builds static-data/stations.json from LTA's MRT Station Exit dataset on data.gov.sg. No key needed.
// Output: [name, "MRT" or "LRT", [[lat, lng] of each exit]].
import { writeFile } from 'node:fs/promises';

const DATASET = 'd_b39d3a0871985372d7e1637193335da5';
// Newer stations, and exits added to older ones, are filed under a line code instead of a name.
const BY_CODE = {
  CC9: 'PAYA LEBAR', CC30: 'KEPPEL', CC31: 'CANTONMENT', CC32: 'PRINCE EDWARD ROAD',
  DT4: 'HUME', DT18: 'TELOK AYER', DT36: 'XILIN', 'DT37 / TE31': 'SUNGEI BEDOK',
  NE18: 'PUNGGOL COAST', TE30: 'BEDOK SOUTH',
};
const NOT_OPEN = ['MARINA SOUTH']; // listed, but trains don't stop there yet (December 2026)
const SPELLING = {
  'ONE-NORTH': 'one-north', HARBOURFRONT: 'HarbourFront', MACPHERSON: 'MacPherson',
  'GARDENS BY THE BAY': 'Gardens by the Bay',
};

const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}. The existing file was left alone.`);
  return res.json();
};
const title = (name) => SPELLING[name] ?? name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

const { data } = await get(`https://api-open.data.gov.sg/v1/public/api/datasets/${DATASET}/poll-download`);
const { features } = await get(data.url);

const stations = new Map();
for (const { properties, geometry } of features) {
  const raw = properties.STATION_NA.trim();
  const full = BY_CODE[raw] ? `${BY_CODE[raw]} MRT STATION` : raw;
  const [, name, kind] = full.match(/^(.+) (MRT|LRT) STATION$/) ?? [];
  if (!name) {
    console.error(`Skipped "${raw}": add it to BY_CODE in this script if it is open.`);
    continue;
  }
  if (NOT_OPEN.includes(name)) continue;
  const [lng, lat] = geometry.coordinates;
  if (!stations.has(full)) stations.set(full, [title(name), kind, []]);
  stations.get(full)[2].push([Number(lat.toFixed(5)), Number(lng.toFixed(5))]);
}
if (stations.size < 150) throw new Error(`Only ${stations.size} stations came back. The existing file was left alone.`);

const list = [...stations.values()].sort((a, b) => a[0].localeCompare(b[0], 'en'));
await writeFile(new URL('../static-data/stations.json', import.meta.url), JSON.stringify(list));
console.log(`Saved ${list.length} stations.`);
