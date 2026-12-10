import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Directory, File, FileMode, Paths } from 'expo-file-system';

// EPUB and PDF files imported into the in-app reader. They live ONLY on this phone
// (owner decision 2026-12-08: no upload, so no storage bill and no hosting of
// copyrighted files): Documents/books/<userBookId>.epub|.pdf, plus a small index in
// AsyncStorage holding the file and where the reader left off.
//
// Keyed by user_books.id, so a second account on the same phone never sees
// another reader's books. Deleting the app deletes the files.

const KEY = 'quire.ebooks.v1';

export interface LocalEbook {
  fileUri: string;
  /** Original file name, shown nowhere but handy when a file won't open. */
  name: string;
  /** foliate CFI of the last position, or null to start at the text. */
  cfi: string | null;
  /** 0–1 through the book at that position. */
  fraction: number;
  /** When the position was saved here, to compare with the synced one. */
  positionAt?: number;
  importedAt: number;
}

type Index = Record<string, LocalEbook>;

async function readIndex(): Promise<Index> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Index;
  } catch (e) {
    console.warn('[ebooks] index unreadable', e);
    return {};
  }
}

const writeIndex = (index: Index) => AsyncStorage.setItem(KEY, JSON.stringify(index));

/** Every book with an EPUB in Quire on this phone, for the Library's EPUB filter. */
export async function listEbookIds(): Promise<Set<string>> {
  return new Set(Object.keys(await readIndex()));
}

/** The imported file for this book, or null (also when the file has gone missing). */
export async function getEbook(userBookId: string): Promise<LocalEbook | null> {
  const index = await readIndex();
  const entry = index[userBookId];
  if (!entry) return null;
  if (!new File(entry.fileUri).exists) {
    delete index[userBookId];
    await writeIndex(index);
    return null;
  }
  return entry;
}

export class NotAnEpubError extends Error {}
export class FileTooLargeError extends Error {}

/** The reader hands the whole file to the WebView as base64, which peaks at a few
 *  times its size in memory; past this a low-RAM Android phone runs out.
 *  ponytail: a fixed cap; stream it in acknowledged chunks to lift it. */
export const MAX_BOOK_MB = 75;

function checkSize(f: File) {
  let size: number | null = null;
  try {
    size = f.size;
  } catch (e) {
    console.warn('[ebooks] size unknown', e); // let it through; the reader still copes with most
  }
  if (size != null && size > MAX_BOOK_MB * 1024 * 1024) throw new FileTooLargeError(String(size));
}

/** The first bytes of a file, without reading the rest of it. */
export function headBytes(f: File, n: number): Uint8Array {
  const h = f.open(FileMode.ReadOnly);
  try {
    return h.readBytesSync(n);
  } finally {
    h.close();
  }
}

/** What a file really is, from its first bytes (a zip is an EPUB here). */
function sniffBook(f: File): 'epub' | 'pdf' | null {
  const b = headBytes(f, 5);
  if (b[0] === 0x50 && b[1] === 0x4b) return 'epub';
  if (String.fromCharCode(...b) === '%PDF-') return 'pdf';
  return null;
}

/** A cached copy whose name lacks .epub/.pdf gets the one its bytes say. */
async function withBookExtension(tmp: File, original: string): Promise<File> {
  if (/\.(epub|pdf)$/i.test(tmp.name)) return tmp;
  const kind = sniffBook(tmp);
  if (!kind) {
    tmp.delete();
    throw new NotAnEpubError(original);
  }
  const named = new File(Paths.cache, `${tmp.name}.${kind}`);
  await tmp.move(named);
  return named;
}

/** PDFs open in the PDF build of the reader (fixed pages, no highlights). */
export const isPdfFile = (nameOrUri: string) => /\.pdf$/i.test(nameOrUri);

/**
 * Opens the system file picker and copies the chosen EPUB or PDF into Quire's
 * cache, not yet attached to any book. Resolves null when the reader cancels.
 */
export async function pickEpubToCache(): Promise<File | null> {
  // Android file managers often label EPUBs as plain binary, so it gets a wider
  // filter and the extension is checked below instead.
  const picked = await File.pickFileAsync({
    mimeTypes: Platform.OS === 'ios'
      ? ['application/epub+zip', 'application/pdf']
      : ['application/epub+zip', 'application/pdf', 'application/octet-stream'],
  });
  if (picked.canceled) return null;
  const src = picked.result;
  checkSize(src);
  // A name without .epub/.pdf is common for Android providers: trust the bytes.
  const tmp = new File(Paths.cache, `import-${Date.now()}-${src.name.replace(/[^\w.-]/g, '_')}`);
  await src.copy(tmp);
  return withBookExtension(tmp, src.name);
}

/**
 * An EPUB opened in Quire from another app (file:// on iOS, content:// on
 * Android), copied into the cache like a picked file. Whether it really is an
 * EPUB is checked when its details are read, not from the name: Android
 * content URIs often have none.
 */
export async function copyIncomingToCache(uri: string): Promise<File> {
  const src = new File(uri);
  checkSize(src);
  // The provider's display name (content:// paths are opaque ids like msf_1234).
  let display = '';
  try {
    display = src.name;
  } catch (e) {
    console.warn('[ebooks] no display name', e);
  }
  const base = (display || decodeURIComponent(uri.split('/').pop() ?? '')).replace(/[^\w.-]/g, '_') || 'book';
  let tmp = new File(Paths.cache, `import-${Date.now()}-${base}`);
  await src.copy(tmp);
  tmp = await withBookExtension(tmp, base);
  // iOS puts "Open in" files in Documents/Inbox; don't let copies pile up there.
  if (uri.includes('/Inbox/')) {
    try {
      src.delete();
    } catch (e) {
      console.warn('[ebooks] could not clear the Inbox copy', e);
    }
  }
  return tmp;
}

/** Moves a cached EPUB or PDF into the book's slot and remembers it. Replaces any earlier file. */
export async function attachEbook(userBookId: string, src: File, name = src.name): Promise<LocalEbook> {
  const dir = new Directory(Paths.document, 'books');
  if (!dir.exists) dir.create({ intermediates: true });
  const index = await readIndex();
  // New file in first, old one out after: a failed move (storage full) must not
  // cost the reader the copy they already had.
  const ext = isPdfFile(src.name) ? 'pdf' : 'epub';
  const staged = new File(dir, `${userBookId}.incoming.${ext}`);
  if (staged.exists) staged.delete();
  await src.move(staged);
  // The earlier file may have the other extension (an EPUB replaced by a PDF).
  const old = index[userBookId] ? new File(index[userBookId].fileUri) : null;
  if (old?.exists) old.delete();
  const dest = new File(dir, `${userBookId}.${ext}`);
  if (dest.exists) dest.delete();
  await staged.move(dest);

  // Replacing a file: a position synced for the PREVIOUS one must not win, so
  // stamp this one as newer. A first import keeps none, so a position synced
  // from another phone still opens the book where it was left.
  const entry: LocalEbook = { fileUri: dest.uri, name, cfi: null, fraction: 0, importedAt: Date.now(), ...(old ? { positionAt: Date.now() } : {}) };
  index[userBookId] = entry;
  await writeIndex(index);
  return entry;
}

/** Book page shortcut: pick a file and attach it to this book in one go. */
export async function importEbook(userBookId: string): Promise<LocalEbook | null> {
  const tmp = await pickEpubToCache();
  return tmp ? attachEbook(userBookId, tmp) : null;
}

export async function saveEbookPosition(userBookId: string, cfi: string, fraction: number) {
  const index = await readIndex();
  const entry = index[userBookId];
  if (!entry) return;
  index[userBookId] = { ...entry, cfi, fraction, positionAt: Date.now() };
  await writeIndex(index);
}

export async function removeEbook(userBookId: string) {
  const index = await readIndex();
  const entry = index[userBookId];
  if (!entry) return;
  try {
    const f = new File(entry.fileUri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('[ebooks] could not delete file', e);
  }
  delete index[userBookId];
  await writeIndex(index);
}

// ── Reading preferences ─────────────────────────────────────────────────────

export type ReaderThemeKey = 'paper' | 'sepia' | 'night';
export type ReaderFontKey = 'serif' | 'sans' | 'original';

export interface ReaderPrefs {
  theme: ReaderThemeKey;
  fontSize: number;
  font: ReaderFontKey;
  /** Skip the "Track this read?" question and always track. */
  autoTrack: boolean;
}

export const READER_THEMES: Record<ReaderThemeKey, { label: string; bg: string; fg: string; muted: string; link: string; chrome: string; dark: boolean }> = {
  // The app's own paper and ink.
  paper: { label: 'Paper', bg: '#F6EEDF', fg: '#241E19', muted: '#6B6156', link: '#B4532F', chrome: '#FCF8ED', dark: false },
  sepia: { label: 'Sepia', bg: '#EFDFBF', fg: '#3A2E22', muted: '#6E5C46', link: '#9C4A22', chrome: '#F6EAD0', dark: false },
  night: { label: 'Night', bg: '#17130F', fg: '#E8DDCB', muted: '#A89A86', link: '#F6A07D', chrome: '#231D17', dark: true },
};

export const READER_FONTS: Record<ReaderFontKey, { label: string; css: string | null }> = {
  serif: { label: 'Serif', css: "'Iowan Old Style', Palatino, Georgia, 'Noto Serif', serif" },
  sans: { label: 'Sans', css: "-apple-system, system-ui, Roboto, sans-serif" },
  original: { label: "Book's", css: null },
};

export const FONT_SIZES = [14, 16, 18, 20, 22, 25, 28];
const PREFS_KEY = 'quire.readerPrefs.v1';
export const DEFAULT_PREFS: ReaderPrefs = { theme: 'paper', fontSize: 18, font: 'serif', autoTrack: false };

export async function loadReaderPrefs(): Promise<ReaderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<ReaderPrefs>) } : DEFAULT_PREFS;
  } catch (e) {
    console.warn('[ebooks] prefs unreadable', e);
    return DEFAULT_PREFS;
  }
}

export function saveReaderPrefs(p: ReaderPrefs) {
  AsyncStorage.setItem(PREFS_KEY, JSON.stringify(p)).catch((e) => console.warn('[ebooks] prefs not saved', e));
}
