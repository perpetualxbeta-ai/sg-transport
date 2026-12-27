// The food list for one station or bus stop. With a Google key it shows Google's ratings and
// reviews. Every such fetch is billed to the owner, so it happens once per place opened, and
// nothing from Google is written to storage. Without one, or once the day's allowance is used,
// it shows the places saved in static-data/food.json, each linking to its page on Google Maps.
import { $, el } from './dom.js';

const NEAR_M = 500; // keep in step with RADIUS_M in scripts/fetch-food.py
const PAGE = 30;
const ERRORS = {
  google_rejected_key: 'Google rejected the key, so ratings are missing here. Check GOOGLE_MAPS_KEY as the README describes. ',
  google_limit: "Today's allowance of Google ratings is used up. ",
};
const PRICE = {
  PRICE_LEVEL_FREE: 'Free', PRICE_LEVEL_INEXPENSIVE: '$', PRICE_LEVEL_MODERATE: '$$',
  PRICE_LEVEL_EXPENSIVE: '$$$', PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
};

let shown = null;  // id of the place on screen
let places = null; // Google's answer for it
let sort = 'rated';

// LTA shortens names in ways that Google Maps doesn't always recognise.
const LONG = {
  Int: 'Bus Interchange', Stn: 'Station', Ter: 'Terminal', Ctrl: 'Central', Bt: 'Bukit', Upp: 'Upper',
  Nth: 'North', Sth: 'South', Lor: 'Lorong', Jln: 'Jalan', Cplx: 'Complex', Pk: 'Park', Sch: 'School',
};
const spell = (text) => text
  .replace(/^(Opp|Aft|Bef) /, '')
  .replace(/ Exit \w+/, '')
  .split('/')[0]
  .replace(/\b[A-Z][a-z]+\b/g, (word) => LONG[word] ?? word);

// Both naming the spot and centring the map on it. Coordinates written into the search
// words don't work: Google Maps treats them loosely and shows places across the island. This only opens the area;
// Google decides the order, and its app measures distance from the phone, not from the stop.
export function mapsLink({ name, area, lat, lng }) {
  const place = spell(name);
  const road = area && !/Interchange|Station|Terminal/.test(place) ? `, ${spell(area)}` : ''; // those names are enough
  const words = `restaurants near ${place}${road} Singapore`;
  return `https://www.google.com/maps/search/${encodeURIComponent(words)}/@${lat},${lng},17z`;
}

// place: { id, name, sub, area, mapsName, lat, lng, points: [[lat, lng], ...] }
export function showFood(place) {
  $('food-name').textContent = `Food near ${place.name}`;
  $('food-sub').textContent = place.sub;
  $('food-maps').href = mapsLink({ ...place, name: place.mapsName });
  if (shown === place.id) return; // the browser can announce one navigation twice
  shown = place.id;
  load(place);
}

export function hideFood() {
  shown = null;
  places = null;
}

async function load(place) {
  places = null;
  $('food-results').hidden = true;
  $('food-more').hidden = true;
  $('food-hint').hidden = true;
  $('food-maps').hidden = true;
  $('food-credit').hidden = true;
  $('food-note').textContent = 'Loading food places';
  try {
    const res = await fetch(`/api/food?lat=${place.lat}&lng=${place.lng}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (shown !== place.id) return;
    places = data.places.map((p) => ({ ...p, metres: nearest(place, p.lat, p.lng) }));
    render();
  } catch (e) {
    if (shown === place.id) await showSaved(place, ERRORS[e.message] ?? '');
  }
}

// ---------- places saved in the app ----------

async function showSaved(place, why) {
  let list;
  try {
    list = await savedNear(place);
  } catch {
    if (shown !== place.id) return;
    shown = null; // so that opening it again retries
    $('food-note').textContent = "Can't load the food list. Check your connection.";
    $('food-maps').hidden = false;
    return;
  }
  if (shown !== place.id) return;
  $('food-bar').hidden = true;
  $('food-results').hidden = !list.length;
  $('places').replaceChildren();
  const more = () => {
    const from = $('places').children.length;
    $('places').append(...list.slice(from, from + PAGE).map(savedRow));
    const left = list.length - $('places').children.length;
    $('food-more').hidden = !left;
    $('food-more').textContent = `Show more (${left} left)`;
  };
  $('food-more').onclick = more;
  more();
  $('food-credit').hidden = false;
  $('food-maps').hidden = !!list.length;
  $('food-hint').hidden = !list.length;
  $('food-hint').textContent = `Nearest to ${place.area ? 'the stop' : 'a station exit'} first. Tap a place for its ratings and reviews on Google Maps.`;
  $('food-note').textContent = why + (list.length
    ? `${list.length} food places within ${NEAR_M} m in a straight line, so the walk may be longer. Some may have closed or moved.`
    : `No food places are listed within ${NEAR_M} m.`);
}

// The list is stored in squares of 0.01 degrees, about 1 km. Get each one within reach.
async function savedNear(place) {
  const reach = NEAR_M / 111_000;
  const squares = (i) => {
    const all = place.points.map((p) => p[i]);
    const first = Math.floor((Math.min(...all) - reach) * 100);
    const last = Math.floor((Math.max(...all) + reach) * 100);
    return Array.from({ length: last - first + 1 }, (_, n) => first + n);
  };
  const files = squares(0).flatMap((lat) => squares(1).map((lng) => `/static-data/food/${lat}_${lng}.json`));
  const parts = await Promise.all(files.map(async (file) => {
    const res = await fetch(file);
    if (res.status === 404) return []; // nothing to eat in that square
    if (!res.ok) throw new Error('food list');
    return res.json();
  }));
  return parts.flat()
    .map(([name, kind, address, lat, lng]) => ({ name, kind, address, metres: nearest(place, lat, lng) }))
    .filter((p) => p.metres <= NEAR_M)
    .sort((a, b) => a.metres - b.metres);
}

function savedRow(p) {
  const query = [p.name, p.address, 'Singapore'].filter(Boolean).join(', ');
  const a = link('', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`);
  a.className = 'saved';
  const words = el('span');
  words.append(el('strong', null, p.name), el('span', 'facts', [p.kind, p.address].filter(Boolean).join(' · ')));
  a.append(words, el('span', 'far', far(p.metres)));
  const li = el('li');
  li.append(a);
  return li;
}

// ---------- shared ----------

const far = (metres) => `${Math.max(10, Math.round(metres / 10) * 10)} m`;
const nearest = (place, lat, lng) => Math.min(...place.points.map((at) => distance(at, [lat, lng])));

export function distance([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const x = (lng2 - lng1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  return Math.hypot(x, (lat2 - lat1) * rad) * 6_371_000;
}

// ---------- Google's answer ----------

// Pulls a rating towards 4.0 until enough people have voted, so that one
// five-star vote doesn't beat a 4.6 from a thousand people.
const score = (p) => (p.rating ? (p.rating * p.ratings + 4 * 50) / (p.ratings + 50) : 0);

function render() {
  const list = [...places].sort(sort === 'near' ? (a, b) => a.metres - b.metres : (a, b) => score(b) - score(a));
  $('food-bar').hidden = false;
  $('food-maps').hidden = false;
  $('food-results').hidden = !list.length;
  $('places').replaceChildren(...list.map(row));
  $('food-note').textContent = list.length
    ? 'Up to 20 popular places within about 500 m. Distances are in a straight line, so the walk may be longer. '
      + '"Top rated" also counts how many people rated a place. Reviews are the few Google finds most relevant, not all of them.'
    : 'Google lists no food places within about 500 m.';
}

function link(text, href, label) {
  const a = el('a', null, text);
  if (href) a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  if (label) a.setAttribute('aria-label', label);
  return a;
}

function row(p) {
  const li = el('li');
  const name = el('h2');
  name.append(link(p.name, p.url));
  const open = p.open === null ? null : p.open ? 'Open' : 'Closed';
  const facts = [far(p.metres), p.kind, PRICE[p.price], open];
  li.append(name, el('p', 'score', p.rating ? `★ ${p.rating.toFixed(1)}` : 'No rating'),
    el('p', 'facts', facts.filter(Boolean).join(' · ')),
    el('p', 'count', p.ratings ? `${p.ratings.toLocaleString('en-SG')} rating${p.ratings === 1 ? '' : 's'}` : ''));
  if (p.credits.length) {
    const credit = el('p', 'facts', 'Listing from ');
    p.credits.forEach((c, i) => credit.append(i ? ', ' : '', link(c.name, c.url)));
    li.append(credit);
  }
  if (p.reviews.length) {
    const box = el('details');
    box.append(el('summary', null, 'Read reviews'), ...p.reviews.map((r) => review(r, p.name)));
    li.append(box);
  }
  return li;
}

function review(r, placeName) {
  const box = el('div', 'review');
  const who = el('p', 'who');
  if (r.photo) {
    const img = el('img');
    img.src = r.photo;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    who.append(img);
  }
  const words = el('span');
  words.append(link(r.author, r.authorUrl), ` · ★ ${r.rating} · ${r.when}${r.translated ? ' · Translated by Google' : ''}`);
  who.append(words);
  const links = el('p', 'links');
  if (r.url) links.append(link('View on Google Maps', r.url, `${r.author}'s review of ${placeName} on Google Maps`));
  if (r.report) links.append(link('Report', r.report, `Report ${r.author}'s review`));
  box.append(who, el('p', 'said', r.text), links);
  return box;
}

for (const button of $('sort').children) {
  button.addEventListener('click', () => {
    sort = button.dataset.sort;
    for (const b of $('sort').children) b.setAttribute('aria-pressed', b === button);
    render();
  });
}
