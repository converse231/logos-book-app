// How each achievement LOOKS: one painted subject per ladder, one frame per tier,
// and the number drawn by the app. 49 planned badges from ~14 paintings.
//
// The art is the output of scripts/gen-badge-art.js (assets/badges/*.webp). Metro
// only resolves literal require()s, so every file is spelled out; a subject whose
// painting has not landed yet is simply absent from SUBJECT_ART and the medallion
// falls back to the painted ink glyph from AppIcon. Adding art is: drop the PNG in
// assets/_originals/badges/, run the script, add one line below.
//
// Tier names are the curio grades readers already know (Found -> Luminous).

import type { Badge } from '@/services/types';

export type BadgeTier = 'found' | 'polished' | 'gilded' | 'luminous';

export const FRAME_ART: Record<BadgeTier, number> = {
  found: require('@/assets/badges/frame-found.webp'),
  polished: require('@/assets/badges/frame-polished.webp'),
  gilded: require('@/assets/badges/frame-gilded.webp'),
  luminous: require('@/assets/badges/frame-luminous.webp'),
};

/** Keyed by ladder ("pages") or special ("night-owl") — the PNG's file name. */
export const SUBJECT_ART: Partial<Record<string, number>> = {
  pages: require('@/assets/badges/pages.webp'),
  hours: require('@/assets/badges/hours.webp'),
  books: require('@/assets/badges/books.webp'),
  streak: require('@/assets/badges/streak.webp'),
  sessions: require('@/assets/badges/sessions.webp'),
  days: require('@/assets/badges/days.webp'),
  speed: require('@/assets/badges/speed.webp'),

  // Specials. Not achievements in the database yet; when they are, a slug is the
  // file name with underscores (night_owl ↔ night-owl) and picks this up by itself.
  'audiobook-ears': require('@/assets/badges/audiobook-ears.webp'),
  'buddy-read': require('@/assets/badges/buddy-read.webp'),
  curator: require('@/assets/badges/curator.webp'),
  'den-keeper': require('@/assets/badges/den-keeper.webp'),
  doorstopper: require('@/assets/badges/doorstopper.webp'),
  'early-bird': require('@/assets/badges/early-bird.webp'),
  'format-juggler': require('@/assets/badges/format-juggler.webp'),
  'genre-hopper': require('@/assets/badges/genre-hopper.webp'),
  'leap-reader': require('@/assets/badges/leap-reader.webp'),
  'lifes-too-short': require('@/assets/badges/lifes-too-short.webp'),
  luminous: require('@/assets/badges/luminous.webp'),
  marathon: require('@/assets/badges/marathon.webp'),
  'night-owl': require('@/assets/badges/night-owl.webp'),
  'novella-snack': require('@/assets/badges/novella-snack.webp'),
  'page-one-day-one': require('@/assets/badges/page-one-day-one.webp'),
  'perfect-month': require('@/assets/badges/perfect-month.webp'),
  'quote-collector': require('@/assets/badges/quote-collector.webp'),
  restored: require('@/assets/badges/restored.webp'),
  'second-helping': require('@/assets/badges/second-helping.webp'),
  'slow-and-steady': require('@/assets/badges/slow-and-steady.webp'),
};

/** The colour that owns each tier — the kicker, the confetti, the glow. */
export const TIER_TINT: Record<BadgeTier, string> = {
  found: '#C8892C',
  polished: '#7D8A96',
  gilded: '#F3C24C',
  luminous: '#9A7BD6',
};

export const TIER_NAME: Record<BadgeTier, string> = {
  found: 'Found',
  polished: 'Polished',
  gilded: 'Gilded',
  luminous: 'Luminous',
};

/**
 * The live achievements (supabase/migrations/20260609000000_complete_session.sql),
 * placed on the ladders from the plan. A slug missing here still renders: its kind
 * picks a subject and it gets the Found frame.
 */
const BY_SLUG: Record<string, { subject: string; tier: BadgeTier }> = {
  first_session: { subject: 'sessions', tier: 'found' },
  pages_500: { subject: 'pages', tier: 'found' },
  pages_5000: { subject: 'pages', tier: 'polished' },
  streak_7: { subject: 'streak', tier: 'found' },
  streak_30: { subject: 'streak', tier: 'polished' },
  streak_100: { subject: 'streak', tier: 'gilded' },
  streak_365: { subject: 'streak', tier: 'gilded' },
  books_5: { subject: 'books', tier: 'found' },
  books_25: { subject: 'books', tier: 'polished' },
  consistent_30: { subject: 'days', tier: 'polished' },
  speed_60: { subject: 'speed', tier: 'found' },
};

const BY_KIND: Record<string, string> = {
  streak: 'streak',
  volume: 'pages',
  consistency: 'days',
  speed: 'speed',
  milestone: 'books',
};

export interface BadgeLook {
  tier: BadgeTier;
  frame: number;
  /** null until the subject's painting lands — render the glyph instead. */
  subject: number | null;
  /** Drawn on the medallion; null for one-off badges, where it would mean nothing. */
  numeral: string | null;
}

export function badgeLook(b: Pick<Badge, 'slug' | 'kind' | 'unlockThreshold'>): BadgeLook {
  const placed = BY_SLUG[b.slug];
  if (!placed) {
    // A special: its own painting, the Gilded frame, and no number. A threshold
    // on a one-off ("10" on Night Owl) reads as noise, not as a tier.
    const own = SUBJECT_ART[b.slug.replace(/_/g, '-')];
    if (own) return { tier: 'gilded', frame: FRAME_ART.gilded, subject: own, numeral: null };
  }
  const p = placed ?? { subject: BY_KIND[b.kind] ?? 'sessions', tier: 'found' as const };
  return {
    tier: p.tier,
    frame: FRAME_ART[p.tier],
    subject: SUBJECT_ART[p.subject] ?? null,
    numeral: b.unlockThreshold > 1 ? compact(b.unlockThreshold) : null,
  };
}

/** 7 → "7", 5000 → "5K". The stamp is small. */
export function compact(n: number): string {
  return n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n);
}
