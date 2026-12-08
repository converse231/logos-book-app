// One runnable check for lib/shareCard.ts: `node lib/shareCard.test.mjs`
// (Node 22.18+ strips the types itself). The carousel order and the week maths
// decide what a reader sees first when they share, so those are what is pinned.
import assert from 'node:assert';
import { readName, shortDate, fmtMinutes, buildWeek, layoutsFor } from './shareCard.ts';

// Read names by hour.
assert.equal(readName(new Date(2026, 11, 2, 4, 59)), 'Night read');
assert.equal(readName(new Date(2026, 11, 2, 5, 0)), 'Morning read');
assert.equal(readName(new Date(2026, 11, 2, 12, 0)), 'Afternoon read');
assert.equal(readName(new Date(2026, 11, 2, 20, 40)), 'Evening read');
assert.equal(readName(new Date(2026, 11, 2, 21, 0)), 'Night read');
assert.equal(shortDate(new Date(2026, 11, 2)), 'Wed, Dec 2');

assert.equal(fmtMinutes(51), '51m');
assert.equal(fmtMinutes(72), '1h 12m');
assert.equal(fmtMinutes(120), '2h');

// Week: Sunday first, today flagged, later days future, same-day rows summed.
const week = buildWeek(
  [
    { date: '2026-11-29', minutes: 40 },
    { date: '2026-12-02', minutes: 30 },
    { date: '2026-12-02', minutes: 21 },
    { date: '2026-11-28', minutes: 99 }, // last week: ignored
  ],
  new Date(2026, 11, 2, 20, 40),
);
assert.deepEqual(week.map((d) => d.letter).join(''), 'SMTWTFS');
assert.equal(week[0].minutes, 40);
assert.equal(week[3].minutes, 51);
assert.equal(week[3].today, true);
assert.deepEqual(week.map((d) => d.future), [false, false, false, false, true, true, true]);

// Carousel order.
const base = { mode: 'session', hasRange: true, streak: 23, streakMilestone: false, isPersonalBest: false, hasWeek: true };
assert.deepEqual(layoutsFor(base), ['feature', 'stats', 'route', 'grid', 'progress', 'minimal', 'streak', 'week', 'bookmark']);
// A personal best leads; a milestone streak comes next and is not repeated later.
assert.deepEqual(layoutsFor({ ...base, isPersonalBest: true, streakMilestone: true }).slice(0, 3), ['pb', 'streak', 'feature']);
assert.equal(layoutsFor({ ...base, streakMilestone: true }).filter((l) => l === 'streak').length, 1);
// Audiobook / re-share without pages: no page route or progress ring.
const noRange = layoutsFor({ ...base, hasRange: false, streak: null, hasWeek: false });
assert.ok(!noRange.includes('route') && !noRange.includes('progress') && !noRange.includes('streak') && !noRange.includes('week'));
assert.equal(layoutsFor({ ...base, mode: 'streak' })[0], 'streak');
assert.ok(!layoutsFor({ ...base, mode: 'report' }).includes('pb'));
assert.deepEqual(layoutsFor({ ...base, mode: 'quote' }), ['quote']);

console.log('shareCard: ok');
