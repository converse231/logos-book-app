// One runnable check for the closet's art plumbing:
//  1. the review renderer (scripts/check-closet-fit.js) uses the SAME layout maths
//     as the app (components/closet/items.ts layerBox) — if they drift, the
//     renders used to tune fits stop telling the truth;
//  2. every catalogue item has a fit entry and generated art, and every fit entry
//     belongs to a catalogue item.
import assert from 'node:assert';
import fs from 'node:fs';

const app = fs.readFileSync('components/closet/items.ts', 'utf8');
const tool = fs.readFileSync('scripts/check-closet-fit.js', 'utf8');
const norm = (s) => s.replace(/\s+/g, '').replace(/;/g, '');
// The formulas that decide where an item lands, as they appear in each file.
const formulas = [
  ['contain-wide', /if \(item\.aspect > bw \/ bh\)/, /if \(aspect > bw \/ bh\)/],
  ['box-w', /const bw = s\.w \* sc/, /bw = s\.w \* sc/],
  ['box-h', /const bh = s\.h \* sc/, /bh = s\.h \* sc/],
  ['anchor-x', /const cx = s\.x \+ \(f\.dx \?\? 0\)/, /cx = s\.x \+ \(f\.dx \?\? 0\)/],
  ['anchor-y', /const ay = s\.y \+ \(f\.dy \?\? 0\)/, /ay = s\.y \+ \(f\.dy \?\? 0\)/],
  ['align', /s\.align === 'bottom' \? ay - h : s\.align === 'top' \? ay : ay - h \/ 2/, /s\.align === 'bottom' \? ay - h : s\.align === 'top' \? ay : ay - h \/ 2/],
  [
    'layer',
    /if \(b\) return \{ left: b\[0\], top: b\[1\], w: b\[2\], h: b\[3\], rotate: 0, z: s\.z \}/,
    /if \(b\) return \{ left: b\[0\], top: b\[1\], w: b\[2\], h: b\[3\], rotate: 0, z: s\.z \}/,
  ],
];
for (const [name, a, b] of formulas) {
  assert.match(app, a, `items.ts layerBox lost its "${name}" formula — update both files`);
  assert.match(tool, b, `check-closet-fit.js layerBox lost its "${name}" formula — it no longer mirrors the app`);
}

const fit = JSON.parse(fs.readFileSync('components/closet/fit.json', 'utf8'));
const catalog = fs.readFileSync('components/closet/catalog.ts', 'utf8');
const gen = fs.readFileSync('components/closet/art.generated.ts', 'utf8');
const ids = [...catalog.matchAll(/\{ id: '([a-z]+-[a-z]+)'/g)].map((m) => m[1]);
assert.strictEqual(ids.length, 15, `expected 15 catalogue items, found ${ids.length}`);
for (const id of ids) {
  assert.ok(fit.items[id] !== undefined, `${id} has no entry in fit.json`);
  assert.ok(gen.includes(`"${id}": { src: require('@/assets/closet/${id}.webp')`), `${id} has no generated art — run node scripts/gen-closet-art.js`);
  assert.ok(fs.existsSync(`assets/closet/${id}.webp`), `assets/closet/${id}.webp is missing`);
  // A layer's box must sit on Q's canvas, or it draws off him.
  const box = gen.match(new RegExp(`"${id}": \\{[^}]*box: \\[([\\d., ]+)\\]`));
  if (box) {
    const [x, y, w, h] = box[1].split(',').map(Number);
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 440 && y + h <= 660, `${id}: box ${box[1]} is off Q's 440×660 canvas`);
  }
  const slot = id.split('-')[0];
  assert.ok(fit.slots[slot], `${id}: unknown slot ${slot}`);
}
for (const id of Object.keys(fit.items)) assert.ok(ids.includes(id), `fit.json has ${id}, which is not in the catalogue`);
for (const f of ['neutral', 'blink', 'happy', 'smug', 'surprised']) {
  assert.ok(fs.existsSync(`assets/closet/base-${f}.webp`), `base-${f}.webp is missing`);
}
console.log('closetFit: ok');
