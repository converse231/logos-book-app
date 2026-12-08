import { fetchFreeBooks, freeBooksUrl, shortTitle, type FreeBook } from '@/lib/reader/gutenberg';
import { sameBook } from '@/lib/reader/epubMeta';

// Where a reader can actually get a book, for "Get this book" (book preview +
// Wishlist books). Quire can only hand out public-domain books; for everything
// else it points to a library loan or a shop and goes back to tracking.
//
// Two lookups, one request each, both best-effort (null on any failure):
//  - Project Gutenberg: is this exact work there? Then it's free to read in Quire.
//  - Open Library: can it be borrowed free? `ebook_access` = 'borrowable'
//    (free account, Open Library's own reader) or 'public'. 'printdisabled' is
//    accessibility lending only and 'no_ebook' means nothing to borrow.

export type OpenLibraryAccess = 'borrowable' | 'public';

export interface OpenLibraryLoan {
  access: OpenLibraryAccess;
  url: string;
}

const surname = (a?: string) => (a ?? '').split(/\s+/).pop() ?? '';

/** The Gutenberg edition of this work, if there is one. */
export async function findOnGutenberg(title: string, authors: string[], signal?: AbortSignal): Promise<FreeBook | null> {
  const query = [shortTitle(title), surname(authors[0])].filter(Boolean).join(' ');
  if (!query) return null;
  const { books } = await fetchFreeBooks(freeBooksUrl(query), signal);
  // Title AND author must agree: Gutenberg's "Emma" is Austen's, not every Emma.
  return books.find((b) => sameBook({ title, authors, isbn13: null }, { title: b.title, authors: b.author ? [b.author] : [] })) ?? null;
}

/** A free Open Library loan for this book, if one exists. */
export async function findOpenLibraryLoan(
  title: string, authors: string[], isbn13: string | null | undefined, signal?: AbortSignal,
): Promise<OpenLibraryLoan | null> {
  const fields = 'fields=key,title,author_name,ebook_access&limit=5';
  const url = isbn13
    ? `https://openlibrary.org/search.json?q=isbn:${encodeURIComponent(isbn13)}&${fields}`
    : `https://openlibrary.org/search.json?title=${encodeURIComponent(shortTitle(title))}&author=${encodeURIComponent(authors[0] ?? '')}&${fields}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const docs: { key?: string; title?: string; author_name?: string[]; ebook_access?: string }[] = (await res.json()).docs ?? [];
  const hit = docs.find(
    (d) =>
      d.key &&
      (d.ebook_access === 'borrowable' || d.ebook_access === 'public') &&
      (isbn13 || sameBook({ title, authors, isbn13: null }, { title: d.title ?? '', authors: d.author_name ?? [] })),
  );
  return hit ? { access: hit.ebook_access as OpenLibraryAccess, url: `https://openlibrary.org${hit.key}` } : null;
}

/** Plain shop searches (no affiliate tags yet), by ISBN when there is one. */
export function buyLinks(title: string, authors: string[], isbn13: string | null | undefined) {
  const q = encodeURIComponent(isbn13 ?? [title, authors[0]].filter(Boolean).join(' '));
  return {
    bookshop: `https://bookshop.org/search?keywords=${q}`,
    amazon: `https://www.amazon.com/s?k=${q}&i=stripbooks`,
  };
}
