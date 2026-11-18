// The level-up celebration, claimed once per level.
//
// session-complete used to be the ONLY place a level-up was celebrated, which
// silently dropped every level crossed any other way: the "I read today" check-in
// closes straight back to Home, an offline session syncs from the queue with no
// screen at all, and the live path itself depended on a follow-up read that
// swallowed its own errors. A reader crossed into level 5 on 2026-10-29 and saw
// nothing but a changed title on Home.
//
// So, like streak milestones (lib/streakCelebration), the level is now compared
// against the last one celebrated. session-complete still pushes the moment
// immediately and marks it seen; Home claims anything that got past it.
//
// Keyed per account, so signing into a higher-level account on the same phone
// is not mistaken for a level-up.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

const KEY = 'quire.levelSeen.v1';

async function storageKey(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    return `${KEY}:${data.session?.user.id ?? 'local'}`;
  } catch (e) {
    console.warn('[levelCelebration] no session for key', e);
    return `${KEY}:local`;
  }
}

/** Record that `level` has been celebrated (or deliberately skipped). */
export async function markLevelSeen(level: number): Promise<void> {
  try {
    await AsyncStorage.setItem(await storageKey(), String(level));
  } catch (e) {
    console.warn('[levelCelebration] mark failed', e);
  }
}

/**
 * Claim the celebration for `level`. Returns the level it climbed FROM when there
 * is something to celebrate, else null.
 *
 * The first read on a device seeds silently — a reader updating the app at level 6
 * should not be congratulated on reaching level 6. A LOWER level (delete_session
 * reverses XP) is stored too, so climbing back is celebrated again.
 */
export async function takeLevelCelebration(level: number): Promise<number | null> {
  if (!Number.isFinite(level) || level < 1) return null;
  try {
    const key = await storageKey();
    const raw = await AsyncStorage.getItem(key);
    if (raw === null || level <= Number(raw)) {
      if (raw === null || level < Number(raw)) await AsyncStorage.setItem(key, String(level));
      return null;
    }
    await AsyncStorage.setItem(key, String(level));
    return Number(raw);
  } catch (e) {
    // Never let a storage hiccup pop a celebration on every focus.
    console.warn('[levelCelebration] take failed', e);
    return null;
  }
}
