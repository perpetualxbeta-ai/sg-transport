// Works out which buses go somewhere, from static-data/routes.json.
// No page code here, so test/routes.test.js can load it.
import { NEAR_M, distance, nearest } from './nearby.js';

let loaded = null; // service -> its one or two directions, each a list of stop codes

export async function loadRoutes() {
  if (!loaded) {
    const res = await fetch('/static-data/routes.json');
    if (!res.ok) throw new Error('routes');
    loaded = await res.json();
  }
  return loaded;
}

// Which direction a live bus is going, given a stop it calls at and where it ends. Null if that isn't clear.
export function wayOf(ways, stop, destination) {
  const fits = ways.flatMap((codes, way) => {
    const on = codes.indexOf(stop);
    return on !== -1 && codes.includes(destination, on + 1) ? [way] : [];
  });
  return fits.length === 1 ? fits[0] : null;
}

// Every direction of the services whose number starts with `text`, the exact number first.
export function servicesLike(routes, text) {
  const wanted = text.toUpperCase();
  return Object.keys(routes)
    .filter((service) => service.startsWith(wanted))
    .sort((a, b) => (b === wanted) - (a === wanted) || a.localeCompare(b, 'en', { numeric: true }))
    .flatMap((service) => routes[service].map((codes, way) => ({ service, way, codes })));
}

// Rough costs in minutes, used only to choose a stop to get off at and to sort. Never shown as times.
const RIDE_MIN = 1.5;  // per stop
const WALK_M = 40;     // straight-line metres per minute: slow, because real walks are longer and riding is easier
const WORTH_MIN = 10;  // a stop nearby must save this much on a bus that also calls here

// Every stop within walking distance of a place: code -> metres.
export function stopsNear(stops, place) {
  const near = new Map();
  for (const s of stops) {
    const metres = nearest(place, s.lat, s.lng);
    if (metres <= NEAR_M) near.set(s.code, metres);
  }
  return near;
}

// The best direct ride per service from one stop to any stop in `reach` (from stopsNear).
// `way` is the route's index, `visit` which of its calls at the stop to board on,
// and `off` where in the route to get off.
export function rides(routes, from, reach) {
  const found = [];
  for (const [service, ways] of Object.entries(routes)) {
    let best = null;
    ways.forEach((codes, way) => {
      let visit = 0;
      for (let on = codes.indexOf(from); on !== -1; on = codes.indexOf(from, on + 1)) {
        visit++;
        // Stop where the bus calls here again: boarding then is quicker.
        for (let off = on + 1; off < codes.length && codes[off] !== from; off++) {
          const metres = reach.get(codes[off]);
          if (metres == null || metres >= (reach.get(from) ?? Infinity)) continue;
          const cost = (off - on) * RIDE_MIN + metres / WALK_M;
          if (!best || cost < best.cost) best = { service, from, way, visit, off, alight: codes[off], count: off - on, metres, cost };
        }
      }
    });
    if (best) found.push(best);
  }
  return found.sort((a, b) => a.cost - b.cost);
}

// The live buses that make this ride. Others with the same number may be going the other way,
// or be on a short trip that ends before the stop to get off at.
export function busesFor(ride, routes, arrivals) {
  const ways = routes[ride.service];
  const codes = ways[ride.way];
  const boards = (way) => way.slice(0, -1).filter((code) => code === ride.from).length;
  return arrivals
    .filter(({ service, destination, visit }) => {
      if (service !== ride.service) return false;
      // An end the saved routes don't have: trust it only if the bus can't be going another way.
      if (!ways.some((way) => way.includes(destination))) return ways.reduce((n, way) => n + boards(way), 0) === 1;
      return codes.includes(destination, ride.off) && (boards(codes) === 1 || visit === ride.visit);
    })
    .flatMap((row) => row.buses)
    .sort((a, b) => a.eta - b.eta);
}

// Stops a short walk away with a direct bus that this stop lacks, or a much quicker ride on one it has.
// `own` is what rides() found for this stop.
export function ridesNearby(routes, stops, from, reach, own) {
  const here = new Map(own.map((r) => [r.service, r.cost]));
  const best = new Map();
  for (const stop of stops) {
    if (stop.code === from.code) continue;
    const walk = distance([from.lat, from.lng], [stop.lat, stop.lng]);
    if (walk > NEAR_M) continue;
    for (const ride of rides(routes, stop.code, reach)) {
      const cost = ride.cost + walk / WALK_M;
      if (cost + WORTH_MIN >= (here.get(ride.service) ?? Infinity)) continue;
      if (cost < (best.get(ride.service)?.cost ?? Infinity)) best.set(ride.service, { ...ride, cost, stop, walk });
    }
  }
  const byStop = new Map();
  for (const { service, stop, walk } of [...best.values()].sort((a, b) => a.cost - b.cost)) {
    if (!byStop.has(stop.code)) byStop.set(stop.code, { ...stop, metres: walk, services: [] });
    byStop.get(stop.code).services.push(service);
  }
  return [...byStop.values()];
}
