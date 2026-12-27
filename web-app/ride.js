// "Next stops": the stops coming up on one bus, following the phone's location.
import { $, el } from './dom.js';
import { far } from './nearby.js';
import { clock } from './times.js';
import { tracker } from './track.js';

const ROUGH_M = 100;   // say so when the phone is less sure of its position than this
const TURNED_M = 200;  // this far backwards along the route, and forwards along the other, is the other way

let ride = null;   // { id, service, way, line, ways, off, track, other } on screen
let watch = null;  // the running location watch
let awake = null;  // keeps the screen on
let fix = null;    // the last position: { place, turned, accuracy, time }
let problem = '';
let earlier = false; // whether the stops already passed are listed
let drawn = '';      // what the list last showed, so it is only rebuilt when it changes

const hashFor = ({ service, way, off }) => `#ride/${service}/${way}${off == null ? '' : `/${off}`}`;

// `ways` is the service's directions, each a list of stops, and `off` the index of the stop to get off at.
export function showRide({ service, way, off, ways, back }) {
  const id = `${service}/${way}`;
  $('ride-back').textContent = back.label;
  $('ride-back').href = back.href;
  if (ride?.id === id) return; // the browser can announce one navigation twice
  const line = ways[way];
  const points = (list) => list.map((s) => [s.lat, s.lng]);
  ride = {
    id, service, way, line, ways, off: line[off] && off > 0 ? off : null,
    track: tracker(points(line), off), other: ways[1 - way] && tracker(points(ways[1 - way])),
  };
  fix = null;
  problem = '';
  earlier = false;
  drawn = '';
  $('ride-plate').textContent = service;
  $('ride-name').textContent = `To ${line.at(-1).name}`;
  render();
  follow();
}

export function hideRide() {
  ride = null;
  rest();
}

// The position stays in memory: it is never saved or sent to the server.
function follow() {
  rest();
  if (!ride || document.hidden) return;
  if (!navigator.geolocation) {
    problem = "This browser can't share your location, so the list below shows the whole route.";
    return render();
  }
  watch = navigator.geolocation.watchPosition(({ coords }) => {
    const at = [coords.latitude, coords.longitude];
    const place = ride.track.add(at, coords.accuracy);
    const other = ride.other?.add(at, coords.accuracy);
    problem = '';
    fix = { place, accuracy: coords.accuracy, time: Date.now(), turned: place.progress < -TURNED_M && other?.progress > TURNED_M };
    render();
  }, (e) => {
    problem = e.code === e.PERMISSION_DENIED
      ? "The app isn't allowed to use your location. Allow it in your phone's settings for this app or browser, then open this page again."
      : "Your phone can't find its location right now. Still trying.";
    render();
  }, { enableHighAccuracy: true, timeout: 20_000 });
  stayAwake();
}

// A web page gets no location once the screen is off, so ask the phone to leave it on. Some can't.
async function stayAwake() {
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (watch == null || awake) lock.release(); // left the page meanwhile
    else awake = lock;
  } catch { /* not supported, or refused on low battery */ }
}

function rest() {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null;
  awake?.release();
  awake = null;
}

const set = (id, text) => {
  // Screen readers announce changes, so leave the same words alone.
  if ($(id).textContent !== text) $(id).textContent = text;
  $(id).hidden = !text;
};

function render() {
  const { line, off } = ride;
  const place = fix && !fix.place.offRoute ? fix.place : null;
  const last = line.length - 1;
  const stop = place && line[place.next];
  set('ride-when', !place ? '' : !place.at ? 'Next stop' : place.next === last ? 'Now at the last stop' : 'Now at');
  set('ride-next', stop ? stop.name
    : fix ? "You don't seem to be on this route"
    : problem ? 'No location yet' : 'Finding your location');
  set('ride-far', stop ? [stop.road, `stop ${stop.code}`, !place.at && `${far(place.metres)} away`].filter(Boolean).join(', ') : '');

  let alight = '';
  let soon = false;
  if (place && off != null) {
    const left = off - place.next + (place.at ? 0 : 1); // stops still to come, counting the one to get off at
    const { name } = line[off];
    soon = left <= 1 && place.next <= off;
    alight = place.next > off ? `You've passed ${name}, where you wanted to get off.`
      : left > 1 ? `Get off in ${left} stops, at ${name}.`
      : left === 1 ? `Get off at the next stop, ${name}. Press the bell.`
      : 'This is your stop. Get off here.';
  }
  set('ride-off', alight);
  $('ride-off').classList.toggle('soon', soon);

  $('ride-turn').hidden = !(place && fix.turned);
  if (!$('ride-turn').hidden) {
    const way = 1 - ride.way;
    $('ride-turn').href = `#ride/${ride.service}/${way}`;
    $('ride-turn').textContent = `You seem to be going the other way. Switch to ${ride.service} to ${ride.ways[way].at(-1).name} ›`;
  }

  const notes = [];
  if (problem) notes.push(problem);
  if (fix) notes.push(`Location as of ${clock(fix.time)}.`);
  if (fix?.accuracy > ROUGH_M) notes.push(`It is only accurate to about ${far(fix.accuracy)}, so the next stop may be wrong.`);
  if (!problem) notes.push('Keep this page open: your phone stops sharing its location when the screen is off or you switch apps. It catches up when you come back.');
  notes.push('Distances are in a straight line. Some buses end their trip early, so check the sign on the bus.');
  $('ride-note').textContent = notes.join(' ');
  renderList(place);
}

function renderList(place) {
  const { line, off } = ride;
  const next = place?.next ?? 0;
  const now = [ride.id, place && next, place?.at, off, earlier].join();
  if (now === drawn) return;
  drawn = now;
  $('ride-earlier').hidden = !next;
  $('ride-earlier').textContent = earlier ? 'Hide earlier stops' : `Show ${next} earlier ${next === 1 ? 'stop' : 'stops'}`;
  $('ride-hint').textContent = off == null ? 'Tap the stop where you want to get off.' : 'Tap your stop again to clear it, or tap another.';
  $('ride-stops').replaceChildren(...line.map((s, i) => {
    const button = el('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', i === off);
    const words = el('span');
    words.append(el('strong', null, s.name), el('span', 'facts', [s.road, s.code].filter(Boolean).join(', ')));
    button.append(words);
    const tag = i === off ? 'Get off here' : place && i === next ? (place.at ? 'Now' : 'Next') : '';
    if (tag) button.append(el('span', 'tag', tag));
    button.onclick = () => {
      ride.off = i === ride.off ? null : i;
      history.replaceState(null, '', hashFor(ride)); // so that reloading keeps it
      render();
      $('ride-stops').children[i]?.firstChild.focus({ preventScroll: true });
    };
    const li = el('li', i < next ? 'passed' : place && i === next ? 'next' : '');
    li.hidden = i < next && !earlier;
    li.append(button);
    return li;
  }));
}

$('ride-earlier').addEventListener('click', () => {
  earlier = !earlier;
  render();
});
// Phones pause the location when the page is hidden, and don't always resume it, so start afresh.
document.addEventListener('visibilitychange', follow);
