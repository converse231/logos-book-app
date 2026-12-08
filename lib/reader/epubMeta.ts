import { strFromU8, unzipSync } from 'fflate';

// Reads an EPUB's own details (title, authors, ISBN) on the phone, before it
// becomes a book on the shelf. Only two small entries are ever inflated
// (container.xml, then the package document); the rest of the zip is skipped,
// so a 20MB book costs a few milliseconds.
//
// No imports from the app: lib/reader/epubMeta.test.mjs loads this in node.

export interface EpubMeta {
  title: string | null;
  authors: string[];
  isbn13: string | null;
  language: string | null;
  /** Adobe ADEPT / Apple FairPlay / Readium LCP files can't be opened by any third-party reader. */
  drm: boolean;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === '#'
        ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
        : ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

/** All values of a Dublin Core element, whatever its namespace prefix. */
const all = (xml: string, tag: string) => {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'gi');
  return Array.from(xml.matchAll(re), (m) => decode(m[1])).filter(Boolean);
};

/** ISBN-10 → ISBN-13 (978 prefix, recomputed check digit). */
export function isbn10to13(isbn10: string): string {
  const core = '978' + isbn10.slice(0, 9);
  const sum = core.split('').reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return core + ((10 - (sum % 10)) % 10);
}

/** The first identifier that is an ISBN, normalised to 13 digits. */
export function pickIsbn13(identifiers: string[]): string | null {
  for (const raw of identifiers) {
    const s = raw.replace(/^urn:isbn:/i, '').replace(/[\s-]/g, '');
    if (/^97[89]\d{10}$/.test(s)) return s;
    if (/^\d{9}[\dXx]$/.test(s)) return isbn10to13(s);
  }
  return null;
}

const DRM_FILES = /^META-INF\/(rights\.xml|sinf\.xml|license\.lcpl)$/i;

export function readEpubMeta(bytes: Uint8Array): EpubMeta {
  let drm = false;
  const container = unzipSync(bytes, {
    filter: (f) => {
      if (DRM_FILES.test(f.name)) drm = true;
      return f.name === 'META-INF/container.xml';
    },
  })['META-INF/container.xml'];
  if (!container) throw new Error('NOT_EPUB');

  const opfPath = strFromU8(container).match(/full-path\s*=\s*"([^"]+)"/i)?.[1];
  if (!opfPath) throw new Error('NOT_EPUB');
  const opfBytes = unzipSync(bytes, { filter: (f) => f.name === opfPath })[opfPath];
  if (!opfBytes) throw new Error('NOT_EPUB');

  const opf = strFromU8(opfBytes);
  const metadata = opf.match(/<(?:[\w-]+:)?metadata\b[\s\S]*?<\/(?:[\w-]+:)?metadata>/i)?.[0] ?? opf;
  return {
    title: all(metadata, 'title')[0] ?? null,
    authors: all(metadata, 'creator'),
    isbn13: pickIsbn13(all(metadata, 'identifier')),
    language: all(metadata, 'language')[0] ?? null,
    drm,
  };
}

// ── Matching a file to a book ────────────────────────────────────────────────

const ARTICLES = /^(the|a|an)\s+/;
/** Lower-case, no punctuation, no leading article, no subtitle. */
export const normTitle = (t: string) =>
  t
    .toLowerCase()
    .split(/[:;(]/)[0]
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(ARTICLES, '');

/** Last word of an author name, for "Tolstoy" ≈ "Leo Tolstoy" ≈ "graf Leo Tolstoy". */
const surname = (a: string) => {
  const name = a.includes(',') ? a.split(',')[0] : a.split(/\s+/).pop() ?? a;
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
};

/** True when a shelf/catalog book is plausibly the same work as the file. */
export function sameBook(
  meta: Pick<EpubMeta, 'title' | 'authors' | 'isbn13'>,
  book: { title: string; authors: string[]; isbn13?: string | null },
): boolean {
  if (meta.isbn13 && book.isbn13 && meta.isbn13 === book.isbn13) return true;
  if (!meta.title || normTitle(meta.title) !== normTitle(book.title)) return false;
  if (!meta.authors.length || !book.authors.length) return true;
  const mine = new Set(meta.authors.map(surname));
  return book.authors.some((a) => mine.has(surname(a)));
}
