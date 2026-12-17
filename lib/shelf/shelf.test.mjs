// One runnable check for lib/shelf/shelf.ts: `node lib/shelf/shelf.test.mjs`.
// Pins what would quietly ruin a shelf: the perspective map missing the corners,
// sideways photos standing up wrong, rows that overflow or run through decor,
// piles growing into the shelf above, drag gaps and gravity landing in the wrong
// place, sorts losing books, and a bad doc crashing the screen.
import assert from 'node:assert';
import {
  squareToQuad, applyMap, uprightQuad, turnQuad, quadRatio, layoutRows, arrange, moveEntry,
  cleanShelf, emptyShelf, palette, rainbowKey, inkOn, spineRatio, gapsFor, landingRow, contrast,
} from './shelf.ts';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

// 1. The perspective map sends the unit square's corners to the quad's corners.
const q = [{ x: 0.4, y: 0.1 }, { x: 0.55, y: 0.13 }, { x: 0.6, y: 0.9 }, { x: 0.38, y: 0.85 }];
const m = squareToQuad(q);
[[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 3]].forEach(([u, v, i]) => {
  const p = applyMap(m, u, v);
  near(p.x, q[i].x, `corner ${i} x`);
  near(p.y, q[i].y, `corner ${i} y`);
});
const para = squareToQuad([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1.2, y: 2 }, { x: 0.2, y: 2 }]);
near(para[6], 0, 'affine g');
near(para[7], 0, 'affine h');

// 2. A spine shot lying down stands up with its left end on top; turn = 180°.
const lying = [{ x: 0.1, y: 0.45 }, { x: 0.9, y: 0.45 }, { x: 0.9, y: 0.55 }, { x: 0.1, y: 0.55 }];
const up = uprightQuad(lying, 1000, 1000);
assert.deepStrictEqual(up[0], lying[3], 'top-left of the upright spine is the bottom-left of the lying one');
assert.ok(quadRatio(up, 1000, 1000) < 0.2, 'upright spine is tall and thin');
assert.deepStrictEqual(turnQuad(turnQuad(up)), up, 'two turns are no turn');
assert.deepStrictEqual(uprightQuad(q, 1000, 1000), q, 'an upright quad is left alone');

// 3. Rows never overflow, never run through decor, piles stay under their cap,
//    leans know their side, and every book is placed once in order.
const seq = [];
for (let i = 0; i < 60; i++) {
  const pose = i % 11 === 3 ? 'face' : i % 13 === 5 ? 'lean' : i >= 20 && i < 26 ? 'stack' : 'spine';
  seq.push({ key: `b:${i}`, pose, bw: 8 + (i % 9) * 2, bh: 120 + (i % 4) * 10 });
}
const decor = { 0: [[100, 170]], 1: [[0, 360]], 2: [[300, 360]] }; // shelf 1 is all decor
const blocked = (r) => decor[r] ?? [];
const rows = layoutRows(seq, 360, 130, blocked);
rows.forEach((r, ri) => {
  const end = r.items.at(-1);
  if (end) assert.ok(end.x + end.w <= 360 + 1e-9, `row ${ri} fits`);
  for (const it of r.items) {
    for (const [a, b] of blocked(ri)) assert.ok(it.x >= b || it.x + it.w <= a, `row ${ri} clears decor`);
    if (it.kind === 'pile') assert.ok(it.h <= 130, 'pile under the cap');
    if (it.pose === 'lean') assert.strictEqual(it.leanLeft, it.x > 0, 'lean side');
  }
});
assert.strictEqual(rows[1].items.length, 0, 'a shelf decor fills is left to the decor');
const placed = rows.flatMap((r) => r.items.flatMap((it) => (it.pile ? it.pile.map((p) => p.id) : [it.key])));
assert.deepStrictEqual(placed, seq.map((s) => s.key), 'every book placed once, in order');

// 4. Drag gaps: one before every item plus one at each shelf's end, and the end
//    of a shelf points at the next shelf's first book (or null at the very end).
const gaps = gapsFor(rows, rows.length + 1);
assert.strictEqual(gaps.length, rows.reduce((n, r) => n + r.items.length + 1, 0) + 1);
assert.strictEqual(gaps.at(-1).before, null, 'last gap is the end');
assert.strictEqual(gaps.find((g) => g.row === 0 && g.x === rows[0].items.at(-1).x + rows[0].items.at(-1).w).before, placed[rows[0].items.flatMap((it) => (it.pile ? it.pile : [it])).length], 'end of shelf 0 leads into shelf 2');

// 5. Gravity: a curio falls onto the shelf below it, lands on one it was dropped
//    just into, and never falls out of the case.
const boards = [200, 420, 640];
assert.strictEqual(landingRow(150, boards), 0);
assert.strictEqual(landingRow(210, boards), 0, 'slack: dropped just into the board');
assert.strictEqual(landingRow(260, boards), 1);
assert.strictEqual(landingRow(5000, boards), 2, 'never below the last shelf');

// 6. Sorting is stable and complete; 'mine' appends books it has not seen.
const book = (id, title, author, color) => ({ id, book: { title, authors: [author] }, finishedAt: null, startedAt: null, color });
const books = [book('1', 'Zebra', 'Ann Young', '#2D3E5C'), book('2', 'The Apple', 'Bo Adams', '#7A2E2A'), book('3', 'Moss', 'Cy Lee', '#3F5A3A')];
const doc = { ...emptyShelf(), order: ['b:1', 'b:2'] };
const colorOf = (b) => b.color;
const sizeOf = () => 1;
assert.deepStrictEqual(arrange(doc, books, colorOf, sizeOf), ['b:1', 'b:2', 'b:3']);
assert.deepStrictEqual(arrange({ ...doc, sort: 'title' }, books, colorOf, sizeOf), ['b:2', 'b:3', 'b:1']);
assert.deepStrictEqual(arrange({ ...doc, sort: 'rainbow' }, books, colorOf, sizeOf), ['b:2', 'b:3', 'b:1'], 'red, green, blue');
assert.deepStrictEqual(moveEntry(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
assert.deepStrictEqual(moveEntry(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a']);
assert.deepStrictEqual(moveEntry(['a', 'b', 'c'], 'b', 'b'), ['a', 'b', 'c'], 'in front of itself = stay');

// 7. A hostile or ancient doc comes out renderable; the first build's decor
//    entries survive as decor on the top shelf.
const bad = cleanShelf({
  sort: 'evil', show: ['finished', 'nope'], order: ['b:1', 'x:2', 5, 'b:1', 'c:lantern'], extra: 99,
  decor: [{ key: 'snail', row: 2.4, x: 7, scale: 40 }, { key: 'snail', row: 0, x: 0, scale: 1 }, { row: 1 }],
  books: { 1: { size: 9, pose: 'face', color: 'red', accent: '#ABCDEF' } },
});
assert.strictEqual(bad.sort, 'mine');
assert.deepStrictEqual(bad.show, ['finished']);
assert.deepStrictEqual(bad.order, ['b:1']);
assert.strictEqual(bad.extra, 6);
assert.deepStrictEqual(bad.decor, [
  { key: 'lantern', row: 0, x: 0, scale: 1 },
  { key: 'snail', row: 2, x: 1, scale: 1.8 },
]);
assert.deepStrictEqual(bad.books['1'], { pose: 'face', accent: '#ABCDEF' });
assert.deepStrictEqual(cleanShelf(null), emptyShelf());

// 8. Colour: a red cover with white type is red cloth with cream type; a cover
//    that is mostly white stays white; type always reads.
const px = [];
for (let i = 0; i < 120; i++) px.push(180, 30, 40);
for (let i = 0; i < 130; i++) px.push(250, 248, 240);
const red = palette(px);
assert.ok(parseInt(red.color.slice(1, 3), 16) > 150 && parseInt(red.color.slice(3, 5), 16) < 60, `red cloth, got ${red.color}`);
assert.ok(contrast(red.color, red.accent) >= 2.2, 'accent is visible on the cloth');
const white = [];
for (let i = 0; i < 230; i++) white.push(245, 243, 238);
for (let i = 0; i < 20; i++) white.push(30, 60, 140);
assert.ok(parseInt(palette(white).color.slice(1, 3), 16) > 200, 'a white cover stays white');
assert.ok(rainbowKey('#808080') > rainbowKey('#3F2AA0'), 'grey after violet');
assert.strictEqual(inkOn('#F6EEDF'), '#241E19');
assert.strictEqual(inkOn('#2D3E5C'), '#F7EFE0');
assert.ok(spineRatio(50) === 0.05 && spineRatio(5000) === 0.2, 'spine ratio clamps');

console.log('shelf ok');
