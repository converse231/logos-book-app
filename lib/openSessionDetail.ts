import { router, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import type { ReadingSession, UserBook } from '@/services/types';

// Push the per-session detail (Strava-style, re-shareable). The detail screen
// reads everything from params, so this is the one place that flattens a
// session into strings. `book` is the shelf entry the session belongs to; it can
// be missing if the book was removed.
export function openSessionDetail(s: ReadingSession, book?: UserBook) {
  Haptics.selectionAsync();
  router.push({
    pathname: '/session/detail',
    params: {
      sessionId: s.id,
      title: book?.book.title ?? 'A book',
      cover: book?.book.coverUrl ?? '',
      format: s.format,
      startedAt: s.startedAt,
      durationSeconds: String(s.durationSeconds),
      pagesRead: s.pagesRead != null ? String(s.pagesRead) : '',
      minutesListened: s.minutesListened != null ? String(s.minutesListened) : '',
      pph: s.pph != null ? String(s.pph) : '',
      isPersonalBest: s.isPersonalBest ? '1' : '',
      xpAwarded: String(s.xpAwarded),
      // For the re-share card: who wrote it and where the read sat in the book.
      author: book?.book.authors.join(', ') ?? '',
      startPage: s.startPage != null ? String(s.startPage) : '',
      endPage: s.endPage != null ? String(s.endPage) : '',
      pageCount: String(book?.pageCountOverride ?? book?.book.pageCount ?? ''),
      endedAt: s.endedAt,
    },
  } as unknown as Href);
}
