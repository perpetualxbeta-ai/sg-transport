// Works out how far along a bus route the phone is. No page code here, so test/track.test.js can load it.
import { distance } from './nearby.js';

const STEP_M = 25;    // ignore smaller moves: they are mostly noise
const DRIFT_M = 100;  // how far apart the distance moved and the progress along the route can plausibly be
const MOST = 8;       // no single jump rules a place out for good, so a long gap can be recovered from
const FADE = 0.9;     // older evidence counts for less
const TRAIL = 10;     // positions looked back at to tell which way the phone is going
const AT_M = 50;      // this close along the route counts as being at a stop
const OFF_M = 500;    // further from the line than this, and from a third of a long gap, is off the route

// Where on the straight line from a to b is `at` closest to? The saved routes have no road shapes.
function along(a, b, at) {
  const shrink = Math.cos((at[0] * Math.PI) / 180);
  const [dLat, dLng] = [b[0] - a[0], (b[1] - a[1]) * shrink];
  const part = ((at[0] - a[0]) * dLat + (at[1] - a[1]) * shrink * dLng) / (dLat ** 2 + dLng ** 2 || 1);
  const t = Math.min(1, Math.max(0, part));
  return { t, metres: distance(at, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]) };
}

// Follows one direction of a route, given the [lat, lng] of its stops in order. Roads that a route uses
// twice, such as both sides of a loop, look the same from one position. So this keeps a score for every
// gap between stops, and moving the right way along the route settles it.
// `off` is the stop to get off at, as an index: gaps after it start out less likely.
export function tracker(points, off = null) {
  const lengths = points.slice(1).map((p, i) => distance(points[i], p));
  const starts = [0];
  for (const m of lengths) starts.push(starts.at(-1) + m);
  let last = null; // the last position used: { at, accuracy, spots, best }
  let reached = -1; // the last stop the bus was at
  let trail = []; // how far along the route the last few positions were

  function add(at, accuracy = 0) {
    const moved = last && distance(last.at, at);
    if (last && moved < STEP_M && accuracy > last.accuracy / 2) return place();
    const spots = lengths.map((length, i) => {
      const { t, metres } = along(points[i], points[i + 1], at);
      const where = starts[i] + t * length;
      let score = metres / (50 + accuracy);
      if (last) {
        score += FADE * Math.min(...last.spots.map((s) => s.score + Math.min(MOST, Math.abs(where - s.where - moved) / DRIFT_M)));
      } else {
        // Nothing to go on yet. A loop starts where it ends, so lean towards the start.
        score += i / lengths.length;
        if (off != null && i >= off) score += 1;
      }
      return { score, where, metres, gap: i };
    });
    const best = spots.reduce((a, b) => (b.score < a.score ? b : a));
    last = { at, accuracy, spots, best };
    trail = [...trail.slice(-TRAIL), best.where];
    return place();
  }

  // `next` is the index of the stop coming up, or the one the bus is at. `metres` is how far off it is.
  function place() {
    if (!last) return null;
    const { where, metres, gap } = last.best;
    let next = gap;
    while (next < points.length - 1 && starts[next] < where - AT_M) next++;
    const at = Math.abs(starts[next] - where) <= AT_M && distance(last.at, points[next]) <= AT_M + Math.min(last.accuracy, AT_M);
    if (at) reached = next;
    else if (next === reached && next < points.length - 1) next++; // just pulled away
    return {
      next,
      metres: distance(last.at, points[next]),
      at,
      offRoute: metres > Math.max(OFF_M, lengths[gap] / 3) + last.accuracy,
      progress: where - trail[0], // metres made along the route lately; below zero is backwards
    };
  }

  return { add, place };
}
