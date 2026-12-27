// "Which bus goes there": the direct buses from one stop to a station or another stop.
import { $, el } from './dom.js';
import { NEAR_M, far, nearest } from './nearby.js';
import { busesFor, loadRoutes, rides, ridesNearby, stopsNear } from './routes.js';
import { busTimes, clock, lateNote, stillDue } from './times.js';

const MAX_NEARBY = 5;

let routes = null;  // as loadRoutes() gives them
let trip = null;    // { id, from, place, stops } on screen
let direct = null;  // rides from the chosen stop, once worked out
let latest = null;  // the last arrivals passed to renderGo

// `from` is a stop, `place` a station or stop as made by placeFor() in app.js, `stops` code -> stop.
export async function showGo(from, place, stops) {
  const id = `${from.code}/${place.id}`;
  if (trip?.id === id) return; // the browser can announce one navigation twice
  const mine = trip = { id, from, place, stops };
  direct = null;
  latest = null;
  $('go-name').textContent = `Buses to ${place.name}`;
  $('go-sub').textContent = `From ${from.name}, stop ${from.code}`;
  $('go-back').href = `#go/${from.code}`;
  $('go-maps').href = `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${place.lat},${place.lng}&travelmode=transit`;
  $('go-services').replaceChildren();
  $('go-nearby').hidden = true;
  $('go-note').textContent = 'Finding buses';
  try {
    routes = await loadRoutes();
  } catch {
    if (trip !== mine) return;
    trip = null; // so that opening it again retries
    $('go-note').textContent = "Can't load the bus routes. Check your connection.";
    return;
  }
  if (trip !== mine) return;
  const all = [...stops.values()];
  const reach = stopsNear(all, place);
  direct = rides(routes, from.code, reach);
  // Already within walking distance: no point walking to another stop.
  renderNearby(reach.has(from.code) ? [] : ridesNearby(routes, all, from, reach, direct).slice(0, MAX_NEARBY));
  render();
}

export function hideGo() {
  trip = null;
}

// Called with each new set of arrivals, and every few seconds to count down.
export function renderGo(board, now) {
  latest = { board, now };
  render();
}

function render() {
  if (!trip || !direct) return;
  const { board, now } = latest ?? {};
  const list = direct.map((ride) => {
    const buses = board ? stillDue(busesFor(ride, routes, board.services), now).slice(0, 3) : [];
    return { ride, buses, rank: buses.length ? (buses[0].eta - now) / 60_000 + ride.cost : Infinity };
  });
  // Buses that are coming go first, by roughly when they'd get you there; the rest keep their order.
  if (board) list.sort((a, b) => (a.rank === b.rank ? 0 : a.rank - b.rank));
  $('go-services').hidden = !list.length;
  $('go-services').replaceChildren(...list.map((entry) => row(entry, board, now)));

  const notes = [];
  const walk = nearest(trip.place, trip.from.lat, trip.from.lng);
  if (walk <= NEAR_M) notes.push(`${trip.place.name} is about ${far(walk)} from this stop, so walking may be quicker.`);
  if (!list.length) {
    if (walk > NEAR_M) notes.push(`No direct bus goes from this stop to within ${NEAR_M} m of ${trip.place.name}.`);
  } else {
    if (board) notes.push(`Updated ${clock(board.fetchedAt)}.`);
    const note = lateNote(list.flatMap(({ buses }) => buses));
    if (note) notes.push(note);
    if (board && list.length > 1) notes.push('The bus likely to get you there first is at the top; that order is a rough guess.');
    notes.push('Walks are in a straight line, so they may be longer.');
  }
  notes.push('Only direct buses are listed, not trips that change bus or use the MRT.');
  $('go-note').textContent = notes.join(' ');
}

function row({ ride, buses }, board, now) {
  const off = trip.stops.get(ride.alight);
  const info = el('div');
  const dest = el('p', 'dest');
  dest.append(el('span', null, `${ride.count} ${ride.count === 1 ? 'stop' : 'stops'} to ${off.name}, stop ${off.code}${
    off.code === trip.place.id ? '' : `, then ${far(ride.metres)} on foot`}`));
  info.append(dest);
  if (buses.length) info.append(busTimes(buses, now));
  else if (board) info.append(el('p', 'timetable', 'None due right now'));
  const follow = el('a', 'follow', 'Next stops ›');
  follow.href = `#ride/${ride.service}/${ride.way}/${ride.off}`;
  follow.setAttribute('aria-label', `Next stops on bus ${ride.service}`);
  dest.append(follow);
  const li = el('li');
  li.append(el('span', 'plate', ride.service), info);
  return li;
}

function renderNearby(list) {
  $('go-nearby').hidden = !list.length;
  $('go-stops').replaceChildren(...list.map((s) => {
    const a = el('a', 'saved');
    a.href = `#go/${s.code}/${trip.place.id}`;
    const words = el('span');
    words.append(el('strong', null, s.name),
      el('span', 'facts', `${s.road}, stop ${s.code}`),
      el('span', 'facts', `${s.services.length === 1 ? 'Bus' : 'Buses'} ${s.services.join(', ')}`));
    a.append(words, el('span', 'far', far(s.metres)));
    const li = el('li');
    li.append(a);
    return li;
  }));
}
