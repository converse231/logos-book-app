// The achievement celebration, claimed once per badge.
//
// Same shape as lib/levelCelebration: session-complete shows new badges straight
// away and marks them seen; Home claims anything unlocked any other way (the
// read-today check-in, an offline sync, a session that also levelled up, which
// shows the level first). Until 2026-10-29 a badge got one line at the foot of the
// session ticket, only the FIRST of several was named, and the other paths showed
// nothing at all.
//
// The seen set is per account and seeds silently on first read: a reader updating
// the app with eight badges already earned is not shown eight celebrations.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import type { Badge } from '@/services/types';

const KEY = 'quire.badgesSeen.v1';

async function storageKey(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    return `${KEY}:${data.session?.user.id ?? 'local'}`;
  } catch (e) {
    console.warn('[badgeCelebration] no session for key', e);
    return `${KEY}:local`;
  }
}

async function readSeen(key: string): Promise<Set<string> | null> {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return null;
  try {
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set(); // corrupt: treat as empty rather than re-seeding silently
  }
}

/** Record badges as celebrated. Merges; never forgets an id. */
export async function markBadgesSeen(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const key = await storageKey();
    const seen = (await readSeen(key)) ?? new Set<string>();
    ids.forEach((id) => seen.add(id));
    await AsyncStorage.setItem(key, JSON.stringify([...seen]));
  } catch (e) {
    console.warn('[badgeCelebration] mark failed', e);
  }
}

/**
 * Claim every unlocked badge that has not been celebrated, oldest unlock first,
 * and mark them seen. First read on a device seeds silently and returns [].
 */
export async function takeBadgeCelebrations(badges: Badge[]): Promise<Badge[]> {
  const unlocked = badges.filter((b) => b.unlockedAt);
  try {
    const key = await storageKey();
    const seen = await readSeen(key);
    if (seen === null) {
      await AsyncStorage.setItem(key, JSON.stringify(unlocked.map((b) => b.id)));
      return [];
    }
    const fresh = unlocked
      .filter((b) => !seen.has(b.id))
      .sort((a, b) => (a.unlockedAt ?? '').localeCompare(b.unlockedAt ?? ''));
    if (fresh.length === 0) return [];
    fresh.forEach((b) => seen.add(b.id));
    await AsyncStorage.setItem(key, JSON.stringify([...seen]));
    return fresh;
  } catch (e) {
    // Never let a storage hiccup pop a celebration on every focus.
    console.warn('[badgeCelebration] take failed', e);
    return [];
  }
}

// The queue the badge-unlocked modal plays through. Handed over in memory, like
// the session result: a list of badges does not fit in route params.
let pending: Badge[] = [];
export function setPendingBadges(b: Badge[]) {
  pending = b;
}
export function takePendingBadges(): Badge[] {
  const out = pending;
  pending = [];
  return out;
}
