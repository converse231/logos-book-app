// Streak flame tiers — the TikTok-style "streak unlocked" moment.
//
// The art (2026-11-17) is painted gouache: each flame rises from a book that
// grows grander with the streak, from a struck match at day 1 to a gilded tome at
// 365. Originals in assets/_originals/streak-fires/ (the glossy 2026-08 set is in
// old/); prompts in docs/art-prompts.md §2. Two things are measured out of each
// painting rather than assumed:
//
// 1. FRAMING. `art` is the box of the WHOLE opaque subject (alpha > 140), book and
//    flame together, on the 1254×1254 canvas. flameLayout scales that box to the
//    stage, so a small match and a towering 365 flame both fill it; the growth is
//    in the painting, not in the size on screen. `k` is an optical nudge, unused.
// 2. COLOUR. `ray` (rays, glow, kicker, CTA) and `spark` (confetti) come from the
//    painting's own flame: the dominant saturated hues in the top of the box, the
//    brighter of the two as the ray because it sits on a dark scrim. Days 100/150
//    use a lifted blue for the same reason; their deep navy would vanish.
//
// Metro resolves image assets only from literal require() calls, so the sources are
// spelled out.

import AsyncStorage from '@react-native-async-storage/async-storage';

export interface FlameTier {
  /** Streak day this flame belongs to. */
  day: number;
  source: number;
  /** Rays, glow, kicker, CTA. */
  ray: string;
  /** Confetti's second colour. */
  spark: string;
  /** Source artwork size + the measured box of the flame body inside it. */
  art: { w: number; h: number; x: number; y: number; bw: number; bh: number };
  /** Optical size nudge; 1 (default) = exactly as measured. */
  k?: number;
  /** Animated version (scripts/gen-streak-flames.js): a still book + a strip of
   *  `frames` flame frames, each at `box` (painting px). See FlameArt. */
  anim?: { book: number; flame: number; frames: number; box: { x: number; y: number; w: number; h: number } };
}

export const FLAME_TIERS: FlameTier[] = [
  { day: 1, source: require('@/assets/streak-fires/day-1.webp'), ray: '#FA9D2F', spark: '#F36740', art: { w: 1254, h: 1254, x: 213, y: 209, bw: 706, bh: 924 } },
  { day: 7, source: require('@/assets/streak-fires/day-7.webp'), ray: '#FAAF39', spark: '#F46745', art: { w: 1254, h: 1254, x: 146, y: 256, bw: 951, bh: 867 },
    anim: { book: require('@/assets/streak-fires/day-7-book.webp'), flame: require('@/assets/streak-fires/day-7-flame.webp'), frames: 6, box: { x: 334, y: 173, w: 546, h: 731 } } },
  { day: 14, source: require('@/assets/streak-fires/day-14.webp'), ray: '#F7AD34', spark: '#F46847', art: { w: 1254, h: 1254, x: 172, y: 135, bw: 909, bh: 1018 },
    anim: { book: require('@/assets/streak-fires/day-14-book.webp'), flame: require('@/assets/streak-fires/day-14-flame.webp'), frames: 6, box: { x: 206, y: -3, w: 728, h: 930 } } },
  { day: 30, source: require('@/assets/streak-fires/day-30.webp'), ray: '#FBB33B', spark: '#EE5C34', art: { w: 1254, h: 1254, x: 156, y: 104, bw: 939, bh: 1056 },
    anim: { book: require('@/assets/streak-fires/day-30-book.webp'), flame: require('@/assets/streak-fires/day-30-flame.webp'), frames: 6, box: { x: 282, y: -62, w: 654, h: 831 } } },
  { day: 50, source: require('@/assets/streak-fires/day-50.webp'), ray: '#FBC03A', spark: '#F58239', art: { w: 1254, h: 1254, x: 111, y: 95, bw: 1032, bh: 1070 },
    anim: { book: require('@/assets/streak-fires/day-50-book.webp'), flame: require('@/assets/streak-fires/day-50-flame.webp'), frames: 6, box: { x: 152, y: -86, w: 860, h: 1026 } } },
  { day: 67, source: require('@/assets/streak-fires/day-67.webp'), ray: '#FCBA3D', spark: '#F87249', art: { w: 1254, h: 1254, x: 118, y: 85, bw: 1018, bh: 1096 },
    anim: { book: require('@/assets/streak-fires/day-67-book.webp'), flame: require('@/assets/streak-fires/day-67-flame.webp'), frames: 6, box: { x: 227, y: -168, w: 825, h: 987 } } },
  { day: 100, source: require('@/assets/streak-fires/day-100.webp'), ray: '#5B86D6', spark: '#A0CCF5', art: { w: 1254, h: 1254, x: 139, y: 57, bw: 977, bh: 1142 },
    anim: { book: require('@/assets/streak-fires/day-100-book.webp'), flame: require('@/assets/streak-fires/day-100-flame.webp'), frames: 6, box: { x: 228, y: -9, w: 756, h: 894 } } },
  { day: 150, source: require('@/assets/streak-fires/day-150.webp'), ray: '#6593E2', spark: '#F5BE4C', art: { w: 1254, h: 1254, x: 168, y: 48, bw: 904, bh: 1127 },
    anim: { book: require('@/assets/streak-fires/day-150-book.webp'), flame: require('@/assets/streak-fires/day-150-flame.webp'), frames: 6, box: { x: 234, y: -40, w: 738, h: 877 } } },
  { day: 200, source: require('@/assets/streak-fires/day-200.webp'), ray: '#A269CD', spark: '#F6BD4A', art: { w: 1254, h: 1254, x: 134, y: 66, bw: 986, bh: 1121 },
    anim: { book: require('@/assets/streak-fires/day-200-book.webp'), flame: require('@/assets/streak-fires/day-200-flame.webp'), frames: 6, box: { x: 223, y: -53, w: 748, h: 888 } } },
  { day: 250, source: require('@/assets/streak-fires/day-250.webp'), ray: '#B07AD8', spark: '#F9C355', art: { w: 1254, h: 1254, x: 179, y: 16, bw: 888, bh: 1191 },
    anim: { book: require('@/assets/streak-fires/day-250-book.webp'), flame: require('@/assets/streak-fires/day-250-flame.webp'), frames: 6, box: { x: 271, y: -216, w: 757, h: 974 } } },
  { day: 365, source: require('@/assets/streak-fires/day-365.webp'), ray: '#FAB52F', spark: '#7896DC', art: { w: 1254, h: 1254, x: 156, y: 23, bw: 943, bh: 1191 },
    anim: { book: require('@/assets/streak-fires/day-365-book.webp'), flame: require('@/assets/streak-fires/day-365-flame.webp'), frames: 6, box: { x: 282, y: 25, w: 726, h: 819 } } },
];

/**
 * The dead flame for the broken-streak overlay: a burnt-out wick on a closed book.
 *
 * Its box includes the smoke, which rises well above the book, so the book lands a
 * little smaller than a lit tier's at the same size. That reads correctly: this
 * one is diminished, and it is never on screen beside a lit flame.
 *
 * `ray`/`spark` are ash rather than fire — nothing on that screen should glow.
 */
export const BROKEN_FLAME: FlameTier = {
  day: 0,
  source: require('@/assets/streak-fires/broken.webp'),
  ray: '#8E8880',
  spark: '#B9B2AA',
  art: { w: 1254, h: 1254, x: 207, y: 51, bw: 837, bh: 1167 },
};

const BY_DAY = new Map(FLAME_TIERS.map((f) => [f.day, f]));

/** Exactly on a tier — the only days that earn the celebration. */
export const isStreakTier = (day: number): boolean => BY_DAY.has(day);

/** The tier for a day, falling back to the highest one already passed. */
export function flameForDay(day: number): FlameTier {
  return BY_DAY.get(day) ?? [...FLAME_TIERS].reverse().find((f) => f.day <= day) ?? FLAME_TIERS[0];
}

/**
 * Geometry that makes every flame render at the same visual size despite the
 * inconsistent crops: how big to draw the whole image, and how far to nudge it so
 * the artwork's centre lands in the middle of the box.
 *
 * `dx`/`dy` must be applied as a TRANSFORM, never as a margin. Flexbox centres a
 * child's MARGIN box, so `marginTop: dy` on a centred child moves it by dy/2, not
 * dy — which left every flame sitting half its correction too high and sheared the
 * tip off against the container. A transform runs after layout and moves the exact
 * distance.
 */
export function flameLayout(tier: FlameTier, size: number) {
  const { w, h, x, y, bw, bh } = tier.art;
  const scale = (size * (tier.k ?? 1)) / Math.max(bw, bh);
  const width = w * scale;
  const height = h * scale;
  return {
    width,
    height,
    // content centre, in image space, offset back to the container's centre
    dx: -((x + bw / 2) / w - 0.5) * width,
    dy: -((y + bh / 2) / h - 0.5) * height,
  };
}

const KEY = 'quire.streakCelebrated.v1';

/**
 * Claim the celebration for this streak, if one is owed. Returns the day to
 * celebrate, or null.
 *
 * Deliberately driven off the streak COUNT rather than off a session result, so it
 * fires no matter how the day was logged — a live session, the "I read today"
 * check-in, or an offline session syncing later. Persisted so it fires once and
 * survives a relaunch; compared with `!==` rather than `>` so that a broken streak
 * starting over at day 1 earns its milestones again on the way back up.
 */
export async function takeStreakCelebration(currentStreak: number): Promise<number | null> {
  if (!isStreakTier(currentStreak)) return null;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw !== null && Number(raw) === currentStreak) return null;
    await AsyncStorage.setItem(KEY, String(currentStreak));
    return currentStreak;
  } catch {
    return null; // never let a storage hiccup pop a celebration on every focus
  }
}

const BREAK_KEY = 'quire.streakBreakSeen.v1';

/**
 * Claim the broken-streak overlay for a given break, if it hasn't been shown yet.
 *
 * The break is detected by cron at 00:00 local while the app is closed, so the
 * overlay can only fire on next open. Keyed on the break's TIMESTAMP rather than a
 * boolean so a later break shows its own overlay — and so a user who dismisses
 * without restoring isn't nagged again on every focus while the 48h window is open.
 */
export async function takeBreakOverlay(brokenAt: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(BREAK_KEY);
    if (raw === brokenAt) return false;
    await AsyncStorage.setItem(BREAK_KEY, brokenAt);
    return true;
  } catch {
    return false;
  }
}
