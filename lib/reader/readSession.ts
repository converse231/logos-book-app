// What a tracked read in the in-app reader counts as, before it goes to
// complete_session (which stays the only place streak / XP / fireflies are
// decided). Pure functions, no imports: lib/reader/readSession.test.mjs runs this.
//
// TIME is active time, not wall time: the gap between two page turns counts up
// to IDLE_MS, and backgrounding the app stops the clock. A reader who leaves the
// book open on the nightstand doesn't bank a three-hour session.
//
// PAGES are counted in foliate "locations" (fixed ~1,500-character steps), which
// don't change with type size the way screen pages do. Only small FORWARD steps
// count; a jump through the contents or the slider is navigation, not reading.
// Locations become print pages by the book's length (the reader's own page count,
// else the catalog's); with no length known, one location ≈ one page.
// Finally pages are capped at MAX_PPH per active hour, so flicking through a book
// can't farm XP.

export const IDLE_MS = 3 * 60_000;
export const MAX_PPH = 150;
export const MAX_STEP_LOCS = 3;
export const MIN_ACTIVE_MS = 60_000;

export interface ReadState {
  startedAtMs: number;
  activeMs: number;
  /** null while paused (app in the background). */
  lastActivityMs: number | null;
  lastLoc: number | null;
  readLocs: number;
  locTotal: number | null;
  fraction: number;
}

export function startRead(now: number, loc: number | null, locTotal: number | null, fraction: number): ReadState {
  return { startedAtMs: now, activeMs: 0, lastActivityMs: now, lastLoc: loc, readLocs: 0, locTotal, fraction };
}

/** A tap or page turn: bank the time since the last one, up to IDLE_MS. */
export function markActivity(s: ReadState, now: number): ReadState {
  const gap = s.lastActivityMs == null ? 0 : Math.max(0, Math.min(now - s.lastActivityMs, IDLE_MS));
  return { ...s, activeMs: s.activeMs + gap, lastActivityMs: now };
}

/** The app went to the background: bank what was read, then stop the clock. */
export function pauseRead(s: ReadState, now: number): ReadState {
  return { ...markActivity(s, now), lastActivityMs: null };
}

/** Back in the foreground: the clock restarts from now, not from when it paused. */
export function resumeRead(s: ReadState, now: number): ReadState {
  return { ...s, lastActivityMs: now };
}

export function onLocation(
  s: ReadState, now: number, loc: number | null, locTotal: number | null, fraction: number,
): ReadState {
  const next = markActivity(s, now);
  let readLocs = next.readLocs;
  if (loc != null && next.lastLoc != null) {
    const step = loc - next.lastLoc;
    if (step > 0 && step <= MAX_STEP_LOCS) readLocs += step;
  }
  return { ...next, readLocs, lastLoc: loc ?? next.lastLoc, locTotal: locTotal ?? next.locTotal, fraction };
}

export interface ReadSummary {
  activeMs: number;
  pages: number;
  startPage: number;
  endPage: number;
  /** Long enough to be worth a session. Shorter reads are simply not recorded. */
  qualifies: boolean;
}

/**
 * The page range to send. endPage is where the reader IS (fraction × length),
 * so complete_session moves the book's progress to the right place; startPage is
 * set back by the pages counted, so end − start is exactly what was read even
 * if the reader jumped around.
 */
export function summarize(s: ReadState, now: number, pageLength: number | null, currentPage: number): ReadSummary {
  const done = s.lastActivityMs == null ? s : markActivity(s, now);
  const raw = pageLength && done.locTotal ? Math.round((done.readLocs / done.locTotal) * pageLength) : done.readLocs;
  const cap = Math.floor((done.activeMs / 3_600_000) * MAX_PPH);
  const pages = Math.max(0, Math.min(raw, cap));
  const position = pageLength ? Math.round(done.fraction * pageLength) : currentPage + pages;
  const endPage = Math.max(position, pages);
  return { activeMs: done.activeMs, pages, startPage: endPage - pages, endPage, qualifies: done.activeMs >= MIN_ACTIVE_MS };
}
