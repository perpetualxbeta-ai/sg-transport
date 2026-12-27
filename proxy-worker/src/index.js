// GET /api/arrivals?stop=83139 -> live arrivals for one stop, cached for 15 seconds.
// GET /api/food -> food places nearby, see food.js.
// Everything else is served from the static assets.
import { food } from './food.js';

const LTA_URL = 'https://datamall2.mytransport.sg/ltaodataservice/v3/BusArrival';
const TTL_MS = 15_000;
const MAX_ENTRIES = 1000;

// Held in memory rather than the Cache API, which does nothing on workers.dev addresses.
const cache = new Map();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!['/api/arrivals', '/api/food'].includes(url.pathname)) return error(404, 'not_found');
    if (request.method !== 'GET') return error(405, 'method_not_allowed');
    if (url.pathname === '/api/food') return food(request, env, url);

    const stop = url.searchParams.get('stop') ?? '';
    if (!/^\d{5}$/.test(stop)) return error(400, 'bad_stop_code');
    if (!env.LTA_ACCOUNT_KEY) return error(500, 'missing_key');

    const hit = cache.get(stop);
    if (hit && Date.now() - hit.at < TTL_MS) return ok(hit.body, 'HIT');

    let raw;
    try {
      const res = await fetch(`${LTA_URL}?BusStopCode=${stop}`, {
        headers: { AccountKey: env.LTA_ACCOUNT_KEY, accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 403) return error(502, 'lta_rejected_key');
      if (!res.ok) return error(502, 'lta_unavailable');
      raw = await res.json();
    } catch {
      return error(502, 'lta_unavailable');
    }

    const at = Date.now();
    const body = { stop, fetchedAt: at, services: normalise(raw) };
    cache.delete(stop);
    cache.set(stop, { at, body });
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
    return ok(body, 'MISS');
  },
};

// One row per service and direction. A loop service can call at the same stop twice,
// heading different ways, so its buses are split by destination and visit.
export function normalise(raw) {
  const rows = new Map();
  for (const s of raw.Services ?? []) {
    for (const bus of [s.NextBus, s.NextBus2, s.NextBus3]) {
      const eta = Date.parse(bus?.EstimatedArrival ?? '');
      if (Number.isNaN(eta)) continue; // LTA sends blanks when there is no further bus
      const id = `${s.ServiceNo}|${bus.DestinationCode}|${bus.VisitNumber}`;
      if (!rows.has(id)) {
        rows.set(id, {
          service: s.ServiceNo, operator: s.Operator, destination: bus.DestinationCode,
          visit: Number(bus.VisitNumber) || 1, buses: [],
        });
      }
      rows.get(id).buses.push({
        eta,
        live: Number(bus.Monitored) === 1, // otherwise it is only the operator's timetable
        load: bus.Load || null,
        type: bus.Type || null,
        wheelchair: bus.Feature === 'WAB',
      });
    }
  }
  return [...rows.values()].sort((a, b) =>
    a.service.localeCompare(b.service, 'en', { numeric: true }) || a.buses[0].eta - b.buses[0].eta);
}

function ok(body, cacheState) {
  // `now` lets the app count down correctly even when the phone's clock is off.
  return Response.json({ ...body, now: Date.now() }, { headers: { 'Cache-Control': 'no-store', 'X-Cache': cacheState } });
}

function error(status, code) {
  return Response.json({ error: code }, { status, headers: { 'Cache-Control': 'no-store' } });
}
