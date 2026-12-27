// Distances from a station or bus stop. No page code here, so test/nearby.test.js can load it.
export const NEAR_M = 500; // keep in step with RADIUS_M in scripts/fetch-food.py and fetch-play.py

const RAD = Math.PI / 180;
const EARTH_M = 6_371_000;

export function distance([lat1, lng1], [lat2, lng2]) {
  const x = (lng2 - lng1) * RAD * Math.cos(((lat1 + lat2) / 2) * RAD);
  return Math.hypot(x, (lat2 - lat1) * RAD) * EARTH_M;
}

// From the stop, or from whichever station exit is closest.
export const nearest = (place, lat, lng) => Math.min(...place.points.map((at) => distance(at, [lat, lng])));

export function far(metres) {
  const rounded = Math.max(10, Math.round(metres / 10) * 10);
  return rounded < 1000 ? `${rounded} m` : `${(metres / 1000).toFixed(1)} km`;
}

// The `count` stops closest to `at`, nearest first, each with its distance.
export const closestStops = (stops, at, count) => stops
  .map((s) => ({ ...s, metres: distance(at, [s.lat, s.lng]) }))
  .sort((a, b) => a.metres - b.metres)
  .slice(0, count);

// The point of a park closest to `at`: `at` itself when it is inside.
function closestOn(ring, at) {
  let inside = false;
  let best = null;
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]];
    const [dLat, dLng] = [b[0] - a[0], b[1] - a[1]];
    const along = ((at[0] - a[0]) * dLat + (at[1] - a[1]) * dLng) / (dLat ** 2 + dLng ** 2 || 1);
    const t = Math.min(1, Math.max(0, along));
    const spot = [a[0] + t * dLat, a[1] + t * dLng];
    const metres = distance(at, spot);
    if (!best || metres < best.metres) best = { metres, lat: spot[0], lng: spot[1] };
    if ((a[0] > at[0]) !== (b[0] > at[0]) && at[1] < a[1] + ((at[0] - a[0]) / dLat) * dLng) inside = !inside;
  }
  return inside ? { metres: 0, lat: at[0], lng: at[1] } : best;
}

// Rows of static-data/play.json within reach, nearest first. Parks are measured to their edge.
export function playNear(rows, place) {
  const closer = (a, b) => (b.metres < a.metres ? b : a);
  return rows
    .map(([kind, name, where, lat, lng, rings]) => ({
      kind, name, where,
      ...place.points
        .flatMap((at) => (rings ? rings.map((ring) => closestOn(ring, at)) : [{ metres: distance(at, [lat, lng]), lat, lng }]))
        .reduce(closer),
    }))
    .filter((p) => p.metres <= NEAR_M)
    .sort((a, b) => a.metres - b.metres);
}
