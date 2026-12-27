const REFRESH_MS = 20_000;
const MAX_RESULTS = 30;
const LOAD = { SEA: 'Seats', SDA: 'Standing', LSD: 'Packed' };
const ERRORS = {
  missing_key: 'The server has no LTA key yet. Add LTA_ACCOUNT_KEY as the README describes.',
  lta_rejected_key: 'LTA rejected the key. Check LTA_ACCOUNT_KEY.',
  lta_unavailable: "LTA's arrival service isn't answering.",
};

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

let stops = new Map(); // code -> { code, name, road }
let current = null;    // stop code on screen
let board = null;      // last good answer for that stop, plus clock offset
let timer = null;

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

function search(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = [];
  for (const s of stops.values()) {
    if (words.every((w) => s.haystack.includes(w))) found.push(s);
    if (found.length === MAX_RESULTS) break;
  }
  return found;
}

function renderHome() {
  const text = $('q').value.trim();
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
  $('stops').replaceChildren(...list.map((s) => {
    const button = el('button');
    button.className = 'open';
    button.type = 'button';
    const words = el('span');
    words.append(el('span', null, s.name));
    if (s.road) words.append(el('br'), el('span', 'road', s.road));
    button.append(el('span', 'code', s.code), words);
    button.onclick = () => { location.hash = s.code; };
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
    const li = el('li');
    li.append(button, star);
    return li;
  }));
}

// ---------- arrivals ----------

function minutes(eta, now) {
  const m = Math.floor((eta - now) / 60_000);
  return m < 1 ? 'Arr' : `${m} min`;
}

function renderHead() {
  const s = describe(current);
  $('stop-name').textContent = s.name;
  $('stop-sub').textContent = s.road ? `${s.road}, stop ${s.code}` : '';
  const on = saved().includes(current);
  $('save').textContent = on ? '★ Saved' : '☆ Save stop';
  $('save').setAttribute('aria-pressed', on);
  $('back').textContent = saved().length ? '‹ Saved stops' : '‹ Home';
  document.title = `${s.name} | SG Bus Arrival`;
}

function renderBoard() {
  if (!board) return;
  const now = Date.now() + board.offset;
  const rows = [];
  for (const s of board.services) {
    const buses = s.buses.filter((b) => b.eta > now - 60_000); // gone a minute ago: drop it
    if (!buses.length) continue;
    const li = el('li');
    const info = el('div');
    const times = el('div', 'buses');
    for (const b of buses) {
      const cell = el('div', 'bus');
      cell.append(el('span', 'eta', minutes(b.eta, now)));
      cell.append(b.live ? el('span', b.load, LOAD[b.load] ?? '') : el('span', 'timetable', 'Timetable'));
      times.append(cell);
    }
    if (stops.has(s.destination)) info.append(el('p', 'dest', `To ${stops.get(s.destination).name}`));
    info.append(times);
    li.append(el('span', 'plate', s.service), info);
    rows.push(li);
  }
  $('services').replaceChildren(...rows);
  const at = new Date(board.fetchedAt).toLocaleTimeString('en-SG', { timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  $('updated').textContent = rows.length
    ? `Updated ${at}. "Timetable" means the bus isn't being tracked live yet.`
    : `No buses are due at this stop right now. Check the code if you expected some. Updated ${at}.`;
}

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

async function refresh() {
  clearTimeout(timer);
  const stop = current;
  if (!stop || document.hidden) return;
  try {
    const res = await fetch(`/api/arrivals?stop=${stop}`);
    const data = await res.json();
    if (stop !== current) return; // moved to another stop meanwhile
    if (!res.ok) throw new Error(data.error);
    board = { ...data, offset: data.now - Date.now() };
    notice('');
  } catch (e) {
    if (stop !== current) return;
    const why = ERRORS[e.message] ?? "Can't reach the arrival service. Check your connection.";
    if (!board) $('updated').textContent = '';
    notice(board ? `${why} Showing the last times received; retrying.` : `${why} Retrying.`);
  }
  renderBoard();
  clearTimeout(timer);
  timer = setTimeout(refresh, REFRESH_MS);
}

// ---------- navigation ----------

function route() {
  const code = location.hash.slice(1);
  current = /^\d{5}$/.test(code) ? code : null;
  board = null;
  clearTimeout(timer);
  notice('');
  $('home').hidden = !!current;
  $('board').hidden = !current;
  if (current) {
    $('q').value = '';
    $('q').blur();
    $('services').replaceChildren();
    $('updated').textContent = 'Loading arrivals';
    renderHead();
    refresh();
  } else {
    document.title = 'SG Bus Arrival';
    renderHome();
  }
}

$('q').addEventListener('input', () => {
  if (current) {
    // Typing leaves the board; keep what was typed.
    history.pushState(null, '', location.pathname);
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
  const code = /^\d{5}$/.test(text) ? text : text && first?.code;
  if (code) location.hash = code;
});
$('save').addEventListener('click', () => {
  toggleSaved(current);
  renderHead();
});
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);
document.addEventListener('visibilitychange', refresh);
setInterval(renderBoard, 5_000); // count down between refreshes

route();

fetch('/static-data/stops.json')
  .then((r) => (r.ok ? r.json() : []))
  .then((list) => {
    stops = new Map(list.map(([code, name, road]) =>
      [code, { code, name, road, haystack: `${code} ${name} ${road}`.toLowerCase() }]));
    if (current) { renderHead(); renderBoard(); } else renderHome();
  })
  .catch(() => {}); // codes still work without the list

navigator.serviceWorker?.register('/sw.js');
