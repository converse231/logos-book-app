// What each star rating means, in Quire's voice. Ratings move in half-star steps
// (reviews.rating is numeric(2,1), 0.5–5), so every step gets its own words —
// the old five-entry table rounded 3.5 up and called it 4.
export const RATING_LABELS: Record<number, string> = {
  0.5: 'Not for me at all',
  1: 'Not for me',
  1.5: 'A slog',
  2: 'Had its moments',
  2.5: 'Middle of the shelf',
  3: 'A good read',
  3.5: 'Really good',
  4: 'Hard to put down',
  4.5: 'Stayed with me',
  5: 'An all-timer',
};

/** "4" or "3.5" — whole ratings without a trailing ".0". */
export const formatStars = (r: number) => (Number.isInteger(r) ? `${r}` : r.toFixed(1));

/** The label for any rating, snapped to the half-star it displays as. */
export const ratingLabel = (r: number) => RATING_LABELS[Math.round(r * 2) / 2] ?? '';
