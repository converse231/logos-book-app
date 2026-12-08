import { UserBook } from '@/services/types';
import type { QuireApi } from '@/services/api';

// Format-aware progress (blueprint format rule). Audiobooks track minutes, not
// pages — guarding the denominator keeps averages out of NaN / Infinity. Returns
// a 0–1 fraction plus the raw value/max so callers can render either.
export interface BookProgress {
  value: number;
  max: number;
  pct: number;
  isAudio: boolean;
}

export function getBookProgress(ub: UserBook): BookProgress {
  const isAudio = ub.format === 'audiobook';
  const value = isAudio ? ub.currentPositionMin : ub.currentPage;
  const max = isAudio
    ? ub.totalDurationMinutes ?? ub.book.durationMinutes ?? 0
    : ub.pageCountOverride ?? ub.book.pageCount ?? 0;
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return { value, max, pct, isAudio };
}

/**
 * Within the last 10% of a book's length — where appendix, notes and index
 * usually start — so "finished" is a plausible answer here and not only on the
 * literal last page.
 */
export function nearTheEnd(page: number, max: number | null | undefined): boolean {
  return !!max && max > 0 && page >= Math.ceil(max * 0.9);
}

/**
 * Mark a book finished at `endPage`. Finishing short of the listed length means
 * the rest is back matter, so that page becomes this reader's length for the
 * book (progress reads 100%; pages read stay what the sessions recorded).
 * Best-effort: both writes come after the session, which is what counts.
 */
export async function finishBook(
  api: Pick<QuireApi, 'setPageCount' | 'updateBookStatus'>,
  userBookId: string,
  endPage: number | null,
  maxPage: number | null | undefined,
) {
  if (endPage != null && endPage > 0 && maxPage && endPage < maxPage) {
    try {
      await api.setPageCount(userBookId, endPage);
    } catch (e) {
      console.warn('[finishBook] could not save the length', e);
    }
  }
  try {
    await api.updateBookStatus(userBookId, 'finished');
  } catch (e) {
    console.warn('[finishBook] could not mark finished', e);
  }
}
