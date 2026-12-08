// One runnable check for lib/reader/readSession.ts: `node lib/reader/readSession.test.mjs`.
// These numbers become a reading session (streak, XP, fireflies), so the rules
// that keep them honest are what is pinned: idle time, backgrounding, jumps, pace.
import assert from 'node:assert';
import { startRead, onLocation, pauseRead, resumeRead, summarize, IDLE_MS, MAX_PPH } from './readSession.ts';

const MIN = 60_000;
const BOOK = 500; // locations in the book

// 20 minutes, one page turn a minute, one location per turn.
let s = startRead(0, 100, BOOK, 0.2);
for (let i = 1; i <= 20; i++) s = onLocation(s, i * MIN, 100 + i, BOOK, (100 + i) / BOOK);
let r = summarize(s, 20 * MIN, 400, 80);
assert.equal(r.activeMs, 20 * MIN);
assert.equal(r.pages, Math.round((20 / BOOK) * 400)); // 16 print pages
assert.equal(r.endPage, Math.round((120 / BOOK) * 400)); // where the reader is
assert.equal(r.endPage - r.startPage, r.pages);
assert.ok(r.qualifies);

// Idle: a 40-minute gap between page turns counts as 3 minutes.
s = startRead(0, 0, BOOK, 0);
s = onLocation(s, 40 * MIN, 1, BOOK, 1 / BOOK);
assert.equal(summarize(s, 40 * MIN, null, 0).activeMs, IDLE_MS);

// Backgrounding stops the clock until the app comes back.
s = startRead(0, 0, BOOK, 0);
s = pauseRead(s, 2 * MIN);
s = resumeRead(s, 60 * MIN);
s = onLocation(s, 61 * MIN, 1, BOOK, 1 / BOOK);
assert.equal(summarize(s, 61 * MIN, null, 0).activeMs, 3 * MIN);

// Recovery: a read paused when the app was backgrounded (then killed) gains
// nothing however much later it is summarised.
s = pauseRead(onLocation(startRead(0, 0, BOOK, 0), 2 * MIN, 1, BOOK, 1 / BOOK), 3 * MIN);
assert.equal(summarize(s, 30 * 60 * MIN, null, 0).activeMs, 3 * MIN);

// A jump through the contents is navigation: it moves the position, not the count.
s = startRead(0, 10, BOOK, 0.02);
s = onLocation(s, MIN, 11, BOOK, 0.022);
s = onLocation(s, 2 * MIN, 300, BOOK, 0.6); // jumped
s = onLocation(s, 3 * MIN, 301, BOOK, 0.602);
r = summarize(s, 3 * MIN, null, 0);
assert.equal(r.pages, 2);
// Going backwards doesn't count either.
s = onLocation(s, 4 * MIN, 299, BOOK, 0.598);
assert.equal(summarize(s, 4 * MIN, null, 0).pages, 2);

// Pace cap: flicking 3 locations every 2 seconds for 2 minutes.
s = startRead(0, 0, BOOK, 0);
for (let i = 1; i <= 60; i++) s = onLocation(s, i * 2000, i * 3, BOOK, (i * 3) / BOOK);
r = summarize(s, 120_000, null, 0);
assert.equal(r.pages, Math.floor((2 / 60) * MAX_PPH)); // 5, not 180
assert.ok(r.qualifies);

// Under a minute is not a session.
s = onLocation(startRead(0, 0, BOOK, 0), 30_000, 1, BOOK, 0.002);
assert.equal(summarize(s, 30_000, null, 0).qualifies, false);

// No page count known: one location is one page, and the position moves on
// from the book's current page.
s = startRead(0, 0, BOOK, 0);
for (let i = 1; i <= 10; i++) s = onLocation(s, i * MIN, i, BOOK, i / BOOK);
r = summarize(s, 10 * MIN, null, 40);
assert.deepEqual([r.pages, r.startPage, r.endPage], [10, 40, 50]);

console.log('readSession: ok');
