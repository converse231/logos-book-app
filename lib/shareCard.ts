// Pure helpers for the session share card. No imports and only erasable types, so
// lib/shareCard.test.mjs loads this file directly in plain node.

export type CardLayout =
  | 'feature' | 'stats' | 'route' | 'grid' | 'progress'
  | 'minimal' | 'streak' | 'week' | 'pb' | 'bookmark' | 'quote';

/** Which book picture the feature/stats layouts draw. */
export type BookArt = 'cover' | 'mark' | 'none';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Strava names an activity by when it happened ("Evening Run"); so do we. */
export function readName(d: Date): string {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'Morning read';
  if (h >= 12 && h < 17) return 'Afternoon read';
  if (h >= 17 && h < 21) return 'Evening read';
  return 'Night read';
}

/** "Wed, Dec 2" */
export function shortDate(d: Date): string {
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** 51 → "51m", 72 → "1h 12m", 120 → "2h". */
export function fmtMinutes(m: number): string {
  const mins = Math.max(0, Math.round(m));
  const h = Math.floor(mins / 60);
  const r = mins % 60;
  if (h === 0) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export interface WeekDay {
  letter: string;
  minutes: number;
  today: boolean;
  future: boolean;
}

/** This week, Sunday first (same week as the Home strip), from heatmap rows. */
export function buildWeek(days: { date: string; minutes: number }[], now: Date): WeekDay[] {
  const byDate = new Map<string, number>();
  for (const d of days) byDate.set(d.date, (byDate.get(d.date) ?? 0) + (d.minutes || 0));
  const today = ymd(now);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = ymd(d);
    return { letter: 'SMTWTFS'[i], minutes: byDate.get(key) ?? 0, today: key === today, future: key > today };
  });
}

export interface LayoutInput {
  mode: 'session' | 'streak' | 'report' | 'quote';
  /** A page range inside a known page count (never true for audiobooks). */
  hasRange: boolean;
  streak: number | null;
  /** The streak just hit a celebrated tier (7, 14, 30, …). */
  streakMilestone: boolean;
  isPersonalBest: boolean;
  /** This week's minutes are loaded and at least one day has reading. */
  hasWeek: boolean;
}

/**
 * The carousel, in order. Only layouts the data can fill are offered, and a
 * personal best or a streak milestone goes first, so the card that celebrates
 * the moment is the one already on screen.
 */
export function layoutsFor(i: LayoutInput): CardLayout[] {
  const streak = i.streak != null && i.streak > 0;
  if (i.mode === 'streak') {
    return ['streak', 'feature', 'stats', 'minimal', ...(i.hasWeek ? (['week'] as const) : [])];
  }
  if (i.mode === 'report') return ['feature', 'stats', 'grid', 'minimal', 'bookmark'];
  // A highlighted passage from the in-app reader: the quote is the whole card.
  if (i.mode === 'quote') return ['quote'];
  const out: CardLayout[] = [];
  if (i.isPersonalBest) out.push('pb');
  if (i.streakMilestone && streak) out.push('streak');
  out.push('feature', 'stats');
  if (i.hasRange) out.push('route');
  out.push('grid');
  if (i.hasRange) out.push('progress');
  out.push('minimal');
  if (streak && !i.streakMilestone) out.push('streak');
  if (i.hasWeek) out.push('week');
  out.push('bookmark');
  return out;
}
