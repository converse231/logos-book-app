import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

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
  if (!/\.(epub|pdf)$/i.test(src.name)) throw new NotAnEpubError(src.name);
  const tmp = new File(Paths.cache, `import-${Date.now()}-${src.name.replace(/[^\w.-]/g, '_')}`);
  await src.copy(tmp);
  return tmp;
}

/**
 * An EPUB opened in Quire from another app (file:// on iOS, content:// on
 * Android), copied into the cache like a picked file. Whether it really is an
 * EPUB is checked when its details are read, not from the name: Android
 * content URIs often have none.
 */
export async function copyIncomingToCache(uri: string): Promise<File> {
  const base = decodeURIComponent(uri.split('/').pop() ?? '').replace(/[^\w.-]/g, '_') || 'book';
  const name = /\.(epub|pdf)$/i.test(base) ? base : `${base}.epub`;
  const src = new File(uri);
  const tmp = new File(Paths.cache, `import-${Date.now()}-${name}`);
  await src.copy(tmp);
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
  // The earlier file may have the other extension (an EPUB replaced by a PDF).
  const old = index[userBookId] ? new File(index[userBookId].fileUri) : null;
  if (old?.exists) old.delete();
  const dest = new File(dir, `${userBookId}.${isPdfFile(src.name) ? 'pdf' : 'epub'}`);
  if (dest.exists) dest.delete();
  await src.move(dest);

  const entry: LocalEbook = { fileUri: dest.uri, name, cfi: null, fraction: 0, importedAt: Date.now() };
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
