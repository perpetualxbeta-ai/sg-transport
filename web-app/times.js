// The next few buses of one service, as shown on a stop's page and on "Which bus goes there".
import { el } from './dom.js';

const LOAD = { SEA: 'Seats', SDA: 'Standing', LSD: 'Packed' };

function minutes(eta, now) {
  const m = Math.floor((eta - now) / 60_000);
  return m < 1 ? 'Arr' : `${m} min`;
}

export const stillDue = (buses, now) => buses.filter((b) => b.eta > now - 60_000); // gone a minute ago: drop it

// Explains the flag, when any of these buses has it.
export const lateNote = (buses) => (buses.some((b) => b.late)
  ? '"Delayed" means the estimated arrival has kept moving later while you watched, by about that much.' : '');

export function busTimes(buses, now) {
  const times = el('div', 'buses');
  for (const b of buses) {
    const cell = el('div', 'bus');
    cell.append(el('span', 'eta', minutes(b.eta, now)));
    cell.append(b.live ? el('span', b.load, LOAD[b.load] ?? '') : el('span', 'timetable', 'Timetable'));
    if (b.late) cell.append(el('span', 'late', `Delayed ${Math.floor(b.late / 60_000)}\u00a0min`));
    times.append(cell);
  }
  return times;
}

export const clock = (time) => new Date(time).toLocaleTimeString('en-SG', { timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit', second: '2-digit' });
