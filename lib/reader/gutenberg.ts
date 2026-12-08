// Search Project Gutenberg's public-domain catalogue (~75,000 books) from the
// app, using its official OPDS feed for reading apps:
//   https://www.gutenberg.org/ebooks/search.opds/?query=…   (search)
//   https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads   (most read)
// 25 entries a page; a rel="next" link gives the next page. Requests are made
// only when the reader searches or scrolls, one at a time. Downloading a result
// goes through lib/reader/classics.ts downloadClassic (any Gutenberg id works).
//
// The feed is Atom XML; there is no DOMParser in React Native, and the entries
// are flat, so each one is read with small regexes. No imports:
// lib/reader/gutenberg.test.mjs runs the parser in node.

export interface FreeBook {
  id: number;
  title: string;
  author: string | null;
  coverUrl: string;
}

export interface FreeBookPage {
  books: FreeBook[];
  /** Absolute URL of the next page, or null on the last one. */
  next: string | null;
}

const ORIGIN = 'https://www.gutenberg.org';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === '#'
        ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
        : ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

export const gutenbergCover = (id: number) => `${ORIGIN}/cache/epub/${id}/pg${id}.cover.medium.jpg`;

/** Gutenberg titles run long ("Frankenstein; or, The modern Prometheus"); keep the first clause. */
export const shortTitle = (t: string) => t.split(/;|: (?=[A-Z])/)[0].trim();

export function parseFeed(xml: string): FreeBookPage {
  const books: FreeBook[] = [];
  const seen = new Set<number>();
  for (const chunk of xml.split('<entry>').slice(1)) {
    const entry = chunk.split('</entry>')[0];
    // Book entries only: the feed also lists "Authors" / "Subjects" navigation.
    const id = Number(entry.match(/<id>[^<]*\/ebooks\/(\d+)\.opds<\/id>/)?.[1]);
    if (!id || seen.has(id)) continue;
    const title = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    if (!title) continue;
    const author = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1];
    seen.add(id);
    books.push({ id, title: decode(title), author: author ? decode(author) : null, coverUrl: gutenbergCover(id) });
  }
  const nextHref = xml.match(/<link[^>]*rel="next"[^>]*href="([^"]+)"/)?.[1] ?? xml.match(/<link[^>]*href="([^"]+)"[^>]*rel="next"/)?.[1];
  const next = nextHref ? decode(nextHref) : null;
  return { books, next: next ? (next.startsWith('http') ? next : `${ORIGIN}${next}`) : null };
}

/** First page of a search, or the most-downloaded books when the query is empty. */
export function freeBooksUrl(query: string): string {
  const q = query.trim();
  return q
    ? `${ORIGIN}/ebooks/search.opds/?query=${encodeURIComponent(q).replace(/%20/g, '+')}`
    : `${ORIGIN}/ebooks/search.opds/?sort_order=downloads`;
}

export async function fetchFreeBooks(url: string, signal?: AbortSignal): Promise<FreeBookPage> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/atom+xml' } });
  if (!res.ok) throw new Error(`GUTENBERG_${res.status}`);
  return parseFeed(await res.text());
}
