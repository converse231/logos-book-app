// One runnable check for the pouch reel (components/curio/PouchReveal.tsx).
// The landing maths lives in a worklet, so it is mirrored here and the source is
// read to make sure the constants this check assumes are still the real ones.
//
// What must hold, for every cursor position and every prize:
//   1. the reel STOPS on the prize's silhouette
//   2. it never runs backwards (the hand-off target is ahead of the cursor)
//   3. the speed is continuous at the hand-off (no lurch from 14/s to 30/s)
//   4. the full-speed leg is never longer than one lap
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync('components/curio/PouchReveal.tsx', 'utf8');
const num = (name) => Number(src.match(new RegExp(`const ${name} = (\\d+);`))[1]);
const SPIN_RATE = num('SPIN_RATE');
const DECEL_MS = num('DECEL_MS');
assert.match(src, /const DECEL_STEPS = \(SPIN_RATE \* \(DECEL_MS \/ 1000\)\) \/ 3;/, 'DECEL_STEPS derivation changed');
assert.match(src, /Easing\.out\(Easing\.cubic\)/, 'decel easing changed — re-derive the 3x factor');
const DECEL_STEPS = (SPIN_RATE * (DECEL_MS / 1000)) / 3;

// Mirror of the worklet in decel().
function land(c, count, prize) {
  let target = Math.ceil(c + DECEL_STEPS - 0.5);
  while (((target % count) + count) % count !== prize) target++;
  const end = target + 0.5;
  const handoff = end - DECEL_STEPS;
  return { end, handoff, linearMs: ((handoff - c) / SPIN_RATE) * 1000 };
}
const outCubic = (x) => 1 - Math.pow(1 - x, 3);
const shown = (cursor, count) => ((Math.floor(cursor) % count) + count) % count;

for (const count of [11, 13]) {
  for (let prize = 0; prize < count; prize++) {
    for (let c = 0; c < 60; c += 0.37) {
      const { end, handoff, linearMs } = land(c, count, prize);
      assert.strictEqual(shown(end, count), prize, `lands on ${shown(end, count)} not ${prize} (c=${c})`);
      assert.ok(handoff >= c - 1e-9, `runs backwards (c=${c}, handoff=${handoff})`);
      assert.ok(linearMs <= (count / SPIN_RATE) * 1000 + 1e-6, `full-speed leg longer than a lap: ${linearMs}ms`);
      // Initial speed of the decel leg, in steps/s, from a 1ms finite difference.
      const v0 = ((outCubic(0.001 / (DECEL_MS / 1000)) * (end - handoff)) / 0.001);
      assert.ok(Math.abs(v0 - SPIN_RATE) < 0.05, `hand-off speed ${v0.toFixed(2)}/s, spin is ${SPIN_RATE}/s`);
      // Monotonic: the decel leg only ever moves forward.
      let prev = handoff;
      for (let k = 1; k <= 40; k++) {
        const p = handoff + outCubic(k / 40) * (end - handoff);
        assert.ok(p >= prev, 'reel stepped backwards during decel');
        prev = p;
      }
    }
  }
}
console.log('pouchReel: ok');
