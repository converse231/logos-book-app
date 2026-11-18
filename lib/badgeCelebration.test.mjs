// One runnable check for lib/badgeCelebration.ts's claim rules, mirrored here
// (the real one sits on AsyncStorage + a Supabase session).
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync('lib/badgeCelebration.ts', 'utf8');
assert.match(src, /if \(seen === null\) \{/, 'first-read seeding changed — update this mirror');
assert.match(src, /\.filter\(\(b\) => !seen\.has\(b\.id\)\)/, 'unseen filter changed — update this mirror');

function take(store, badges) {
  const unlocked = badges.filter((b) => b.unlockedAt);
  if (store.v === null) {
    store.v = unlocked.map((b) => b.id);
    return [];
  }
  const seen = new Set(store.v);
  const fresh = unlocked
    .filter((b) => !seen.has(b.id))
    .sort((a, b) => (a.unlockedAt ?? '').localeCompare(b.unlockedAt ?? ''));
  fresh.forEach((b) => seen.add(b.id));
  store.v = [...seen];
  return fresh;
}
const mark = (store, ids) => { store.v = [...new Set([...(store.v ?? []), ...ids])]; };

const b = (id, unlockedAt) => ({ id, unlockedAt });
const s = { v: null };
assert.deepStrictEqual(take(s, [b('a', '2026-01-01'), b('b', null)]), [], 'first read seeds silently');
assert.deepStrictEqual(take(s, [b('a', '2026-01-01'), b('b', null)]), [], 'nothing new');
const got = take(s, [b('a', '2026-01-01'), b('c', '2026-10-29T10:00'), b('b', '2026-10-29T09:00')]);
assert.deepStrictEqual(got.map((x) => x.id), ['b', 'c'], 'new badges, oldest unlock first');
assert.deepStrictEqual(take(s, [b('b', '2026-10-29T09:00'), b('c', '2026-10-29T10:00')]), [], 'claimed once');
mark(s, ['d']);
assert.deepStrictEqual(take(s, [b('d', '2026-10-30')]), [], 'session-complete marked it: Home does not replay it');
console.log('badgeCelebration: ok');
