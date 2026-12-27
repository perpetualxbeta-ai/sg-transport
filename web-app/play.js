// Parks, playgrounds and fitness corners near one station or bus stop, from static-data/play.json.
import { $, el } from './dom.js';
import { NEAR_M, far, playNear } from './nearby.js';

const KIND = { park: 'Park', play: 'Playground', fitness: 'Fitness corner' };
const NONE = { all: 'parks, playgrounds or fitness corners', park: 'parks', play: 'playgrounds', fitness: 'fitness corners' };

let rows = null;   // the whole list, once loaded
let shown = null;  // the place on screen
let found = [];    // what is near it
let filter = 'all';

export async function showPlay(place) {
  $('play-name').textContent = `Parks and play near ${place.name}`;
  $('play-sub').textContent = place.sub;
  if (shown?.id === place.id) return; // the browser can announce one navigation twice
  shown = place;
  $('play-results').hidden = true;
  $('play-note').textContent = 'Loading places';
  try {
    if (!rows) {
      const res = await fetch('/static-data/play.json');
      if (!res.ok) throw new Error('play list');
      rows = await res.json();
    }
  } catch {
    if (shown !== place) return;
    shown = null; // so that opening it again retries
    $('play-note').textContent = "Can't load the list. Check your connection.";
    return;
  }
  if (shown !== place) return;
  found = playNear(rows, place);
  render();
}

export function hidePlay() {
  shown = null;
}

function render() {
  const list = found.filter((p) => filter === 'all' || p.kind === filter);
  $('play-results').hidden = !found.length;
  $('play-places').hidden = !list.length;
  $('play-places').replaceChildren(...list.map(row));
  for (const b of $('play-filter').children) b.setAttribute('aria-pressed', b.dataset.kind === filter);
  $('play-note').textContent = list.length
    ? `Within ${NEAR_M} m in a straight line, nearest first, so the walk may be longer. A fitness corner listed at a block is somewhere around that block. Some places may be missing.`
    : `No ${NONE[found.length ? filter : 'all']} are listed within ${NEAR_M} m. Some places may be missing.`;
}

function row(p) {
  const title = p.name || p.where || KIND[p.kind];
  const a = el('a', 'saved');
  a.href = `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  const words = el('span');
  words.append(el('strong', null, title), el('span', 'facts', [KIND[p.kind], p.name && p.where].filter(Boolean).join(' · ')));
  a.append(words, el('span', 'far', p.metres ? far(p.metres) : 'Here'));
  const li = el('li');
  li.append(a);
  return li;
}

for (const button of $('play-filter').children) {
  button.addEventListener('click', () => {
    filter = button.dataset.kind;
    render();
  });
}
