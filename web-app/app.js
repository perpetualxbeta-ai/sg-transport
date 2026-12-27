import { $, el } from './dom.js';
import { closestStops, far } from './nearby.js';
import { showFood, hideFood } from './food.js';
import { showPlay, hidePlay } from './play.js';
import { showGo, hideGo, renderGo } from './go.js';
import { showRide, hideRide } from './ride.js';
import { loadRoutes, servicesLike, wayOf } from './routes.js';
import { lateness } from './late.js';
import { busTimes, clock, lateNote, stillDue } from './times.js';

const REFRESH_MS = 20_000;
const MAX_RESULTS = 30;
const NEAR_COUNT = 10;
const ROUGH_M = 100;     // warn when the phone is less sure of its position than this
const ABROAD_M = 5_000;  // no stop within this: not in Singapore
const FRESH_MS = 60_000; // going back to the list within this reuses the position
// The tabs that list places near a station or stop.
const PLACES = {
  food: { show: showFood, hide: hideFood, title: 'Food', label: 'Find food near a station or stop', near: 'Food', see: 'food' },
  play: {
    show: showPlay, hide: hidePlay, title: 'Parks and play', label: 'Find parks and play near a station or stop',
    near: 'Parks and play', see: 'parks, playgrounds and fitness corners',
  },
};
const ERRORS = {
  missing_key: 'The server has no LTA key yet. Add LTA_ACCOUNT_KEY as the README describes.',
  lta_rejected_key: 'LTA rejected the key. Check LTA_ACCOUNT_KEY.',
  lta_unavailable: "LTA's arrival service isn't answering.",
};

let stops = new Map(); // code -> { code, name, road, lat, lng }
let stations = [];     // { id, name, points } per MRT or LRT station
let tab = 'bus';       // or a key of PLACES
let picker = null;     // on pages that search for a station or stop: { path, label, prompt, savedTitle }
let goFrom = null;     // the stop code "Which bus goes there" starts from
let ride = null;       // on the next stops pages: { service, way, off }, all but the first page having a service
let rideBack = null;   // where the next stops page was opened from
let routes = null;     // as loadRoutes() gives them, once needed
let routesFailed = false;
let lastHash = '';
let current = null;    // stop code on screen
let board = null;      // last good answer for that stop, plus clock offset
let timer = null;
const late = lateness(); // remembers earlier estimates, to flag buses that keep slipping
let stopsLoaded = false; // whether the stop list has been tried, not whether it worked
let near = false;        // "Stops near me" is open, or the stop on screen was opened from it
let here = null;         // { at: [lat, lng], accuracy, time }, the phone's last position
let locating = false;
let nearProblem = '';

// ---------- finding a stop ----------

const describe = (code) => stops.get(code) ?? { code, name: `Stop ${code}`, road: '' };

function saved() {
  try { return JSON.parse(localStorage.getItem('savedStops')) ?? []; } catch { return []; }
}

function toggleSaved(code) {
  const list = saved();
  const next = list.includes(code) ? list.filter((c) => c !== code) : [...list, code];
  localStorage.setItem('savedStops', JSON.stringify(next));
}

const matches = (list, text) => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((s) => words.every((w) => s.haystack.includes(w)));
};
const search = (text) => matches([...stops.values()], text).slice(0, MAX_RESULTS);

function stopRow(s, href) {
  const button = el('button', 'open');
  button.type = 'button';
  const words = el('span');
  words.append(el('span', null, s.name));
  if (s.road) words.append(el('br'), el('span', 'road', s.road));
  button.append(el('span', 'code', s.code), words);
  if (s.metres != null) button.append(el('span', 'far', far(s.metres)));
  button.onclick = () => { location.hash = href; };
  const li = el('li');
  li.append(button);
  return li;
}

function renderPicker() {
  const text = $('q').value.trim();
  const rail = text ? matches(stations, text) : [];
  const list = (text ? search(text) : saved().map(describe).filter((s) => s.lat)).filter((s) => s.code !== goFrom);
  $('list-title').textContent = !text ? (list.length ? picker.savedTitle : picker.prompt)
    : rail.length || list.length ? 'Matching stations and stops'
    : 'No station or stop matches that.';
  $('stops').replaceChildren(
    ...rail.map((s) => stopRow({ code: s.kind, name: s.name }, `${picker.path}/${s.id}`)),
    ...list.map((s) => stopRow(s, `${picker.path}/${s.code}`)),
  );
}

// The buses that match a number, one row per direction.
function renderRides() {
  const text = $('q').value.trim();
  const list = text && routes ? servicesLike(routes, text).slice(0, MAX_RESULTS) : [];
  $('list-title').textContent = routesFailed ? "Can't load the bus routes. Check your connection."
    : !text ? 'Type the number on the front of your bus.'
    : !routes ? 'Loading the bus routes'
    : list.length ? 'Pick your bus and where it is heading' : 'No bus has that number.';
  $('stops').replaceChildren(...list.map(({ service, way, codes }) => {
    const [first, last] = [describe(codes[0]).name, describe(codes.at(-1)).name];
    const loop = codes[0] === codes.at(-1);
    return stopRow({
      code: service,
      name: loop ? `Loop from ${last}` : `To ${last}`,
      road: `${loop ? `By way of ${describe(codes[codes.length >> 1]).name}` : `From ${first}`}, ${codes.length} stops`,
    }, `ride/${service}/${way}`);
  }));
}

function renderHome() {
  const text = $('q').value.trim();
  const nearList = near && !text && !picker && !ride;
  $('near-link').hidden = !!(picker || ride || near || text);
  $('ride-link').hidden = $('near-link').hidden;
  $('go-from').hidden = !goFrom;
  for (const id of ['near-back', 'near-note', 'locate']) $(id).hidden = !nearList;
  if (ride) $('near-back').hidden = false;
  if (ride) return renderRides();
  if (picker) return renderPicker();
  if (nearList) return renderNear();
  const isCode = /^\d{5}$/.test(text);
  let list, title;
  if (text) {
    list = search(text);
    if (isCode && !list.length) list = [describe(text)];
    title = list.length ? 'Matching stops'
      : stops.size ? 'No stop matches that. Try the 5-digit code on the bus stop pole.'
      : 'Enter the full 5-digit code on the bus stop pole.';
  } else {
    list = saved().map(describe);
    title = list.length ? 'Saved stops' : 'Find a stop above, then tap its star to save it here.';
  }
  $('list-title').textContent = title;
  $('stops').replaceChildren(...list.map(starRow));
}

// A stop with its star, as listed on the Buses tab.
function starRow(s) {
  const li = stopRow(s, s.code);
  const star = el('button', 'star');
  star.type = 'button';
  star.setAttribute('aria-label', `Save ${s.name}, stop ${s.code}`);
  const showStar = () => {
    const on = saved().includes(s.code);
    star.textContent = on ? '★' : '☆';
    star.setAttribute('aria-pressed', on);
  };
  // The row stays put when unsaved, so a mistaken tap can be undone.
  star.onclick = () => { toggleSaved(s.code); showStar(); };
  showStar();
  li.append(star);
  return li;
}

// ---------- stops near me ----------

// The position stays in memory: it is never saved or sent to the server.
function locate() {
  if (locating) return;
  if (!navigator.geolocation) {
    nearProblem = "This browser can't share your location. Search for a stop above instead.";
    return renderHome();
  }
  locating = true;
  nearProblem = '';
  const done = () => {
    locating = false;
    if (near && !$('home').hidden) renderHome();
  };
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    here = { at: [coords.latitude, coords.longitude], accuracy: coords.accuracy, time: Date.now() };
    done();
  }, (e) => {
    nearProblem = e.code === e.PERMISSION_DENIED
      ? "The app isn't allowed to use your location. Allow it in your phone's settings for this app or browser, then try again."
      : "Your phone can't find its location right now. Try again, or search for a stop above.";
    done();
  }, { enableHighAccuracy: true, timeout: 15_000 });
  renderHome();
}

function renderNear() {
  const found = here && stops.size ? closestStops([...stops.values()], here.at, NEAR_COUNT) : [];
  const abroad = found.length > 0 && found[0].metres > ABROAD_M;
  const list = abroad ? [] : found;
  $('list-title').textContent = list.length ? 'Stops near you, nearest first' : 'Stops near you';
  $('stops').replaceChildren(...list.map(starRow));
  const notes = [];
  if (locating) notes.push(here ? 'Updating your location.' : 'Finding your location.');
  if (nearProblem) notes.push(nearProblem + (list.length ? ' These stops are from your last known location.' : ''));
  if (here && !stops.size) notes.push(stopsLoaded ? "Can't load the stop list. Check your connection, then reopen the app." : 'Loading the stop list.');
  if (abroad) notes.push('There are no Singapore bus stops near your location.');
  if (list.length) {
    if (here.accuracy > ROUGH_M) {
      notes.push(`Your location is only accurate to about ${far(here.accuracy)}, so the closest stop may not be first.`
        + (here.accuracy > 1000 ? " Turning on precise location in your phone's settings may help." : ''));
    }
    notes.push('Distances are in a straight line, so the walk may be longer.');
  }
  $('near-note').textContent = notes.join(' ');
  $('locate').disabled = locating;
  $('locate').textContent = here ? 'Update my location' : 'Try again';
  $('locate').hidden = locating && !here;
}

// ---------- arrivals ----------

const homeLabel = () => (saved().length ? '‹ Saved stops' : '‹ Home');

function renderHead() {
  const s = describe(current);
  $('stop-name').textContent = s.name;
  $('stop-sub').textContent = s.road ? `${s.road}, stop ${s.code}` : '';
  const on = saved().includes(current);
  $('save').textContent = on ? '★ Saved' : '☆ Save stop';
  $('save').setAttribute('aria-pressed', on);
  $('back').textContent = near ? '‹ Stops near me' : homeLabel();
  $('back').href = near ? '#near' : '#';
  $('walk-here').hidden = !s.lat;
  $('walk-here').href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=walking`;
  for (const key of Object.keys(PLACES)) {
    $(`${key}-here`).href = `#${key}/${current}`;
    $(`${key}-here`).hidden = !s.lat;
  }
  $('go-here').href = `#go/${current}`;
  $('go-here').hidden = !s.lat;
  document.title = `${s.name} | SG Transport`;
}

function renderBoard() {
  if (!board) return;
  const now = Date.now() + board.offset;
  if (goFrom) return renderGo(board, now);
  const rows = [];
  const shown = [];
  for (const s of board.services) {
    const buses = stillDue(s.buses, now);
    if (!buses.length) continue;
    shown.push(...buses);
    const li = el('li');
    const info = el('div');
    const dest = el('p', 'dest');
    dest.append(el('span', null, stops.has(s.destination) ? `To ${stops.get(s.destination).name}` : ''));
    if (stops.size) {
      const follow = el('a', 'follow', 'Next stops ›');
      follow.href = `#ride/${s.service}/${current}-${s.destination}`;
      follow.setAttribute('aria-label', `Next stops on bus ${s.service}`);
      dest.append(follow);
    }
    info.append(dest);
    info.append(busTimes(buses, now));
    li.append(el('span', 'plate', s.service), info);
    rows.push(li);
  }
  $('services').replaceChildren(...rows);
  const at = clock(board.fetchedAt);
  $('updated').textContent = rows.length
    ? `Updated ${at}. "Timetable" means the bus isn't being tracked live yet. ${lateNote(shown)}`.trim()
    : `No buses are due at this stop right now. Check the code if you expected some. Updated ${at}.`;
}

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

async function refresh() {
  clearTimeout(timer);
  const watched = () => current ?? ($('go').hidden ? null : goFrom);
  const stop = watched();
  if (!stop || document.hidden) return;
  try {
    const res = await fetch(`/api/arrivals?stop=${stop}`);
    const data = await res.json();
    if (stop !== watched()) return; // moved to another stop meanwhile
    if (!res.ok) throw new Error(data.error);
    // The server can run as several copies, so an answer may be older than the one on screen.
    if (!board || data.fetchedAt >= board.fetchedAt) {
      late.mark(data);
      board = { ...data, offset: data.now - Date.now() };
    }
    notice('');
  } catch (e) {
    if (stop !== watched()) return;
    const why = ERRORS[e.message] ?? "Can't reach the arrival service. Check your connection.";
    if (!board) $('updated').textContent = '';
    notice(board ? `${why} Showing the last times received; retrying.` : `${why} Retrying.`);
  }
  renderBoard();
  clearTimeout(timer);
  timer = setTimeout(refresh, REFRESH_MS);
}

// ---------- navigation ----------

// #83139 is a stop's arrivals, #food the food search, #food/83139 or #food/bugis-mrt a food list.
// #play works the same way. #go/83139 asks where to go from that stop, and #go/83139/bugis-mrt lists the buses.
// #near is the stops closest to the phone.
// #ride asks which bus you are on, #ride/15/0 follows bus 15 in its first direction, and #ride/15/0/37 also
// has the stop to get off at, counted from 0. #ride/15/83139-10499 works out the direction of the 15 that calls
// at the first stop and ends at the second.
function placeFor(id) {
  const station = stations.find((s) => s.id === id);
  if (station) {
    const { name, kind, points } = station;
    const middle = (i) => (points.reduce((sum, p) => sum + p[i], 0) / points.length).toFixed(5);
    return { id, name, sub: `${kind} station`, lat: middle(0), lng: middle(1), points, mapsName: `${name} ${kind} Station` };
  }
  const stop = stops.get(id);
  return stop && {
    id, name: stop.name, sub: `${stop.road}, stop ${id}`, lat: stop.lat, lng: stop.lng,
    points: [[stop.lat, stop.lng]], mapsName: stop.name, area: stop.road,
  };
}

// What a #ride address means. Starts loading the routes if they aren't there yet, then comes back.
function readRide(service, way, off) {
  if (!routes && !routesFailed) {
    loadRoutes().then((all) => { routes = all; }, () => { routesFailed = true; }).then(() => { if (ride) route(); });
  }
  const ways = service && routes && Object.hasOwn(routes, service) ? routes[service] : null;
  if (!ways || !stops.size || !way) return { service };
  if (way.includes('-')) {
    way = wayOf(ways, ...way.split('-')) ?? '';
    history.replaceState(null, '', `#ride/${service}/${way}`);
  }
  return ways[way] ? { service, way: Number(way), off: off ? Number(off) : null, ways: ways.map((codes) => codes.map(describe)) } : { service };
}

function route() {
  const previous = lastHash;
  lastHash = location.hash;
  if (!previous.startsWith('#ride')) {
    const [a, b] = previous.slice(1).split('/');
    routesFailed = false; // so that opening it again retries
    rideBack = /^\d{5}$/.test(a) ? { href: previous, label: `‹ ${describe(a).name}` }
      : a === 'go' && b ? { href: previous, label: '‹ Which bus goes there' } : null;
  }
  const [first, second, third, fourth] = location.hash.slice(1).split('/');
  goFrom = first === 'go' && /^\d{5}$/.test(second) ? second : null;
  const id = goFrom ? third : second;
  tab = Object.hasOwn(PLACES, first) ? first : 'bus';
  current = /^\d{5}$/.test(first) ? first : null;
  ride = first === 'ride' ? readRide(second, third, fourth) : null;
  near = first === 'near' || (near && !!(current ?? goFrom ?? ride)); // a stop opened from the list leads back to it
  const from = goFrom && describe(goFrom);
  picker = from ? {
    path: `go/${goFrom}`, label: 'Where are you going?', savedTitle: 'Your saved stops',
    prompt: `Type an MRT station or a bus stop to see which buses go there from ${from.name}.`,
  } : PLACES[tab] ? {
    path: tab, label: PLACES[tab].label, savedTitle: `${PLACES[tab].near} near your saved stops`,
    prompt: `Type an MRT station or a bus stop to see ${PLACES[tab].see} nearby.`,
  } : null;
  if (previous.startsWith('#ride') && !ride) $('q').value = '';
  const riding = ride?.way != null;
  // "Which bus goes there" also needs to know where the starting stop is.
  const place = picker && id && (!from || from.lat) ? placeFor(id) : null;
  board = null;
  clearTimeout(timer);
  notice('');
  for (const key of ['bus', ...Object.keys(PLACES)]) {
    if (key === tab) $(`tab-${key}`).setAttribute('aria-current', 'page');
    else $(`tab-${key}`).removeAttribute('aria-current');
  }
  $('q-label').textContent = ride ? 'Which bus are you on?' : picker?.label ?? 'Find your bus stop';
  $('q').placeholder = ride ? 'Bus number' : picker ? 'MRT station, stop code or name' : 'Stop code or name';
  $('home').hidden = !!(current || place || riding);
  $('board').hidden = !current;
  for (const [key, { hide }] of Object.entries(PLACES)) {
    const open = place && key === tab;
    $(key).hidden = !open;
    if (!open) hide();
  }
  $('go').hidden = !(from && place);
  if ($('go').hidden) hideGo();
  $('ride').hidden = !riding;
  if (!riding) hideRide();
  if (from) {
    $('go-from').textContent = `‹ ${from.name}`;
    $('go-from').href = `#${goFrom}`;
  }
  if (current || place || riding) {
    $('q').value = '';
    $('q').blur();
  }
  if (current) {
    $('services').replaceChildren();
    $('updated').textContent = 'Loading arrivals';
    renderHead();
    refresh();
  } else if (riding) {
    document.title = `Next stops on bus ${ride.service} | SG Transport`;
    showRide({ ...ride, back: rideBack ?? { href: '#ride', label: '‹ Choose another bus' } });
  } else if (from && place) {
    document.title = `Buses to ${place.name} | SG Transport`;
    showGo(from, place, stops);
    refresh();
  } else if (place) {
    document.title = `${PLACES[tab].near} near ${place.name} | SG Transport`;
    PLACES[tab].show(place);
  } else {
    document.title = ride ? 'Next stops | SG Transport' : from ? 'Which bus goes there | SG Transport' : PLACES[tab] ? `${PLACES[tab].title} | SG Transport` : near ? 'Stops near me | SG Transport' : 'SG Transport';
    $('near-back').textContent = homeLabel();
    if (ride?.service && !$('q').value) $('q').value = ride.service;
    renderHome();
    if (near && !ride && !(here && Date.now() - here.time < FRESH_MS)) locate();
  }
}

$('q').addEventListener('input', () => {
  if (current || $('home').hidden) {
    // Typing leaves the page on screen; keep what was typed.
    history.pushState(null, '', ride ? '#ride' : picker ? `#${picker.path}` : location.pathname);
    const text = $('q').value;
    route();
    $('q').value = text;
  }
  renderHome();
});
$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('q').value.trim();
  const [first] = search(text);
  if (ride) return $('q').blur(); // a bus has more than one direction, so leave the choice to them
  if (picker) {
    const id = text && (matches(stations, text)[0]?.id ?? search(text).find((s) => s.code !== goFrom)?.code);
    if (id) location.hash = `${picker.path}/${id}`;
    return;
  }
  const code = /^\d{5}$/.test(text) ? text : text && first?.code;
  if (code) location.hash = code;
});
$('locate').addEventListener('click', locate);
$('save').addEventListener('click', () => {
  toggleSaved(current);
  renderHead();
});
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);
document.addEventListener('visibilitychange', refresh);
setInterval(renderBoard, 5_000); // count down between refreshes

route();

const list = (file) => fetch(`/static-data/${file}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);

// Without these lists, 5-digit codes still work.
Promise.all([list('stops.json'), list('stations.json')]).then(([stopList, stationList]) => {
  stops = new Map(stopList.map(([code, name, road, lat, lng]) =>
    [code, { code, name, road, lat, lng, haystack: `${code} ${name} ${road}`.toLowerCase() }]));
  stations = stationList.map(([name, kind, points]) => ({
    id: `${name}-${kind}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, kind, points,
    haystack: `${name} ${kind} station`.toLowerCase(),
  }));
  stopsLoaded = true;
  if (current) { renderHead(); renderBoard(); }
  else if (ride) route();
  else if (picker && !$('home').hidden && location.hash.includes('/')) route();
  else if (!$('home').hidden) renderHome();
});

navigator.serviceWorker?.register('/sw.js');
