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

// ── PDFs ─────────────────────────────────────────────────────────────────────

/** A PDF literal string's contents: escapes undone, UTF-16 (BOM FE FF) decoded. */
function pdfString(raw: string): string {
  const s = raw.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e: string) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : ({ n: '\n', r: '\r', t: '\t', b: '', f: '' } as Record<string, string>)[e] ?? e);
  if (s.charCodeAt(0) === 0xfe && s.charCodeAt(1) === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < s.length; i += 2) out += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    return out.trim();
  }
  return s.trim();
}

/**
 * A PDF's title and author, as far as they can be read without a PDF parser:
 * the XMP packet (stored uncompressed by most tools) or a plain-text Info
 * dictionary. Modern PDFs often compress the Info dictionary, so the file name
 * stands in for the title when neither says anything.
 * ponytail: no object-stream inflate; pdf.js reads those once the book is open.
 */
export function readPdfMeta(bytes: Uint8Array, fileName: string): EpubMeta {
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new Error('NOT_EPUB');
  // Metadata sits near either end; 256 KB of each is plenty and keeps big files cheap.
  const latin1 = (a: Uint8Array) => Array.from(a, (b) => String.fromCharCode(b)).join('');
  const text = bytes.length <= 512 * 1024
    ? latin1(bytes)
    : latin1(bytes.subarray(0, 256 * 1024)) + latin1(bytes.subarray(bytes.length - 256 * 1024));
  const xmp = text.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/)?.[0];
  const xmpUtf8 = xmp ? strFromU8(Uint8Array.from(xmp, (c) => c.charCodeAt(0))) : '';
  const info = (key: string) => {
    const m = text.match(new RegExp(`/${key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`));
    return m ? pdfString(m[1]) : '';
  };
  const fromName = fileName
    .replace(/^import-\d+-/, '')
    .replace(/\.pdf$/i, '')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const title = (xmpUtf8 ? all(xmpUtf8, 'title')[0] : '') || info('Title') || fromName || null;
  const author = (xmpUtf8 ? all(xmpUtf8, 'creator')[0] : '') || info('Author');
  // Tools write junk like "Microsoft Word - draft3.docx" as the title.
  const junk = /\.(docx?|indd|tex|pdf)$|^untitled$/i;
  return {
    title: title && !junk.test(title) ? title : fromName || null,
    authors: author ? [author] : [],
    isbn13: null,
    language: null,
    // Adobe ADEPT (EBX_HANDLER / Adobe.APS) and FileOpen. A plain password
    // ("Standard" handler) is not DRM: pdf.js opens owner-locked files fine.
    drm: /\/Filter\s*\/(EBX_HANDLER|Adobe\.APS|FOPN_)/.test(text),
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
