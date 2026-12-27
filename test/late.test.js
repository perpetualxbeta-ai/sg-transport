import test from 'node:test';
import assert from 'node:assert/strict';
import { lateness } from '../web-app/late.js';

const START = Date.parse('2026-12-27T08:00:00+08:00');
const MIN = 60_000;

// Each step is [seconds since the start, [arrival times in minutes since the start]].
// Gives the minutes late of each bus after the last step.
function watch(steps, { live = () => true, late = lateness(), stop = '83139' } = {}) {
  let buses;
  steps.forEach(([seconds, times], n) => {
    buses = times.map((m) => ({ eta: START + m * MIN, live: live(n) }));
    late.mark({ stop, fetchedAt: START + seconds * 1000, services: [{ service: '15', destination: '77009', visit: 1, buses }] });
  });
  return buses.map((b) => +(b.late / MIN).toFixed(2));
}

test('a bus that keeps slipping is flagged once it is 2 minutes later', () => {
  const steps = [[0, [5, 15, 25]], [20, [6, 15, 25]], [40, [6.9, 15, 25]], [60, [7.5, 15, 25]]];
  assert.deepEqual(watch(steps.slice(0, 3)), [0, 0, 0]);
  assert.deepEqual(watch(steps), [2.5, 0, 0]);
});

test('a bus stuck in traffic is flagged though each change is small', () => {
  const steps = Array.from({ length: 8 }, (_, i) => [i * 20, [5 + i / 3, 15]]);
  assert.deepEqual(watch(steps), [2.33, 0]);
});

test('one jump is not enough, nor is wobbling back and forth', () => {
  assert.deepEqual(watch([[0, [5, 15]], [20, [7.5, 15]], [40, [7.5, 15]]]), [0, 0]);
  assert.deepEqual(watch([[0, [5, 15]], [20, [7, 15]], [40, [5, 15]], [60, [7, 15]]]), [0, 0]);
});

test('the flag goes once the bus catches up', () => {
  const steps = [[0, [5, 15]], [20, [6.5, 15]], [40, [8, 15]], [60, [6.5, 15]], [80, [5.5, 15]]];
  assert.deepEqual(watch(steps.slice(0, 4)), [1.5, 0]);
  assert.deepEqual(watch(steps), [0, 0]);
});

test('the flag stays with its bus when the one in front leaves', () => {
  const steps = [[0, [0.5, 8, 18]], [20, [0.4, 9.2, 18]], [40, [0.6, 10.5, 18]], [60, [10.5, 18, 28]]];
  assert.deepEqual(watch(steps), [2.5, 0, 0]);
});

test('the next bus is not mistaken for a late one', () => {
  assert.deepEqual(watch([[0, [0.3, 3, 12]], [20, [0.2, 3, 12]], [60, [3, 12, 20]], [80, [3.3, 12, 20]]]), [0, 0, 0]);
  assert.deepEqual(watch([[0, [0.3]], [20, [12]], [40, [12.3]]]), [0]);
});

test('a bus that appears in front does not disturb the others', () => {
  const steps = [[0, [12, 20]], [20, [13.2, 20]], [40, [14.5, 20]], [60, [5, 14.5, 20]]];
  assert.deepEqual(watch(steps), [0, 2.5, 0]);
});

test('looking again within 5 minutes is enough, but not after longer', () => {
  assert.deepEqual(watch([[0, [5, 15]], [180, [8, 15]]]), [3, 0]);
  assert.deepEqual(watch([[0, [5, 15]], [400, [8, 15]]]), [0, 0]);
});

test('timetable times are never flagged, nor compared with live ones', () => {
  const steps = [[0, [5]], [20, [6.5]], [40, [8]], [60, [8.2]]];
  assert.deepEqual(watch(steps, { live: () => false }), [0]);
  assert.deepEqual(watch(steps, { live: (n) => n >= 2 }), [0]);
});

test('stops are kept apart, and an answer older than the last is not learned from', () => {
  const late = lateness();
  watch([[0, [5]], [20, [6.5]]], { late });
  assert.deepEqual(watch([[30, [8]]], { late, stop: '83131' }), [0]);
  watch([[10, [3]]], { late });
  assert.deepEqual(watch([[40, [8]]], { late }), [3]);
});
