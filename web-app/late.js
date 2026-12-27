// Spots buses whose estimated arrival keeps moving later. LTA doesn't say when a bus is delayed, so this
// compares each answer for a stop with the ones before it. No page code here, so test/late.test.js can load it.

const MIN = 60_000;
const FORGET_MS = 5 * MIN;  // after this long without an answer, buses can't be told apart safely
const LATE_MS = 2 * MIN;    // flag a bus once it is this much later than first seen
const CLEAR_MS = MIN;       // and stop once it has caught up to within this
const RISE_MS = 15_000;     // smaller moves are noise until they add up to this
const FALL_MS = 30_000;     // moving earlier by this much means it isn't slipping any more
const JUMP_MS = 3 * MIN;    // one bus can't plausibly change by more than this, plus the time since the last answer

// Remembers the answers for each stop. mark(board) sets `late` on every bus: how many milliseconds later
// it is than first estimated, or 0 when it isn't slipping.
export function lateness() {
  const seen = new Map(); // stop -> { at, rows: Map of row -> [{ eta, live, story }] }

  function mark({ stop, fetchedAt, services }) {
    for (const [code, { at }] of seen) if (fetchedAt - at > FORGET_MS) seen.delete(code);
    const before = seen.get(stop);
    const since = before ? fetchedAt - before.at : 0;
    const rows = new Map();
    for (const { service, destination, visit, buses } of services) {
      const id = `${service}|${destination}|${visit}`;
      const now = [...buses].sort((a, b) => a.eta - b.eta);
      const old = since >= 0 ? before?.rows.get(id) ?? [] : [];
      const shift = lineUp(old, now, fetchedAt);
      rows.set(id, now.map((bus, i) => {
        const was = old[i + shift];
        const same = was?.live && bus.live && Math.abs(bus.eta - was.eta) <= JUMP_MS + since;
        // A timetable time says nothing about the bus itself, so its story starts once it is tracked.
        const story = same ? follow(was.story, bus.eta, since) : { first: bus.eta, last: bus.eta, rises: 0, late: false };
        bus.late = story.late ? story.last - story.first : 0;
        return { eta: bus.eta, live: bus.live, story };
      }));
    }
    if (since >= 0) seen.set(stop, { at: fetchedAt, rows });
  }

  return { mark };
}

// LTA gives buses no ID. They stay in order, though, so find how many places the list has moved up since
// the last answer: 1 when the first bus has left, -1 when one has appeared in front.
function lineUp(old, now, time) {
  let best = { cost: Infinity, shift: 0 };
  for (const shift of [0, 1, 2, -1]) {
    const gaps = now.flatMap((bus, i) => (old[i + shift] ? [Math.abs(bus.eta - old[i + shift].eta)] : []));
    if (!gaps.length) continue;
    let cost = gaps.reduce((a, b) => a + b) / gaps.length;
    // A bus that wasn't due yet is unlikely to have left.
    for (const gone of old.slice(0, Math.max(0, shift))) cost += Math.max(0, gone.eta - time);
    if (shift < 0) cost += MIN;
    if (cost < best.cost) best = { cost, shift };
  }
  return best.shift;
}

// `first` is the time to beat, `last` the latest estimate that counted as a move.
function follow({ first, last, rises, late }, eta, since) {
  if (eta - last >= RISE_MS) {
    last = eta;
    rises += since > MIN ? 2 : 1; // a change over a longer wait is more than a one-off
    late ||= rises >= 2 && last - first >= LATE_MS;
  } else if (last - eta >= FALL_MS) {
    if (late && eta - first >= CLEAR_MS) last = eta;
    else return { first: eta, last: eta, rises: 0, late: false };
  }
  return { first, last, rises, late };
}
