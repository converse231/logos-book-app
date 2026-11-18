// One runnable check for lib/levelCelebration.ts's claim rules, mirrored here
// (the real one sits on AsyncStorage + a Supabase session). The rules are what
// decide whether a reader is congratulated, so they are what is pinned.
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync('lib/levelCelebration.ts', 'utf8');
assert.match(src, /raw === null \|\| level <= Number\(raw\)/, 'claim condition changed — update this mirror');

function take(store, level) {
  if (!Number.isFinite(level) || level < 1) return null;
  const raw = store.v;
  if (raw === null || level <= Number(raw)) {
    if (raw === null || level < Number(raw)) store.v = String(level);
    return null;
  }
  store.v = String(level);
  return Number(raw);
}

const s = { v: null };
assert.strictEqual(take(s, 6), null, 'first read must seed silently, not celebrate level 6');
assert.strictEqual(s.v, '6');
assert.strictEqual(take(s, 6), null, 'same level twice must not re-celebrate');
assert.strictEqual(take(s, 7), 6, 'climb celebrates, returning the level climbed FROM');
assert.strictEqual(take(s, 7), null, 'claimed once');
assert.strictEqual(take(s, 6), null, 'a drop (delete_session) is not a celebration');
assert.strictEqual(s.v, '6', 'a drop is remembered');
assert.strictEqual(take(s, 7), 6, 'climbing back after a drop celebrates again');
assert.strictEqual(take(s, 9), 7, 'a two-level jump reports where it came from');
assert.strictEqual(take(s, 0), null);
assert.strictEqual(take(s, NaN), null);
console.log('levelCelebration: ok');
