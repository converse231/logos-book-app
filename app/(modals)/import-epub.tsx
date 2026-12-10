import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { File } from 'expo-file-system';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, RADIUS } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import type { BookSearchResult, UserBook } from '@/services/types';
import { SheetScaffold } from '@/components/shared/SheetScaffold';
import { BookCover } from '@/components/shared/BookCover';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { Kicker } from '@/components/shared/Kicker';
import { FileTooLargeError, MAX_BOOK_MB, NotAnEpubError, attachEbook, copyIncomingToCache, isPdfFile, pickEpubToCache } from '@/lib/reader/ebooks';
import { readEpubMeta, readPdfMeta, sameBook, type EpubMeta } from '@/lib/reader/epubMeta';
import { CLASSICS, downloadClassic } from '@/lib/reader/classics';
import { shortTitle } from '@/lib/reader/gutenberg';
import { track } from '@/lib/analytics';
import { FirstTimeTip } from '@/components/tour/FirstTimeTip';

type Failure = 'drm' | 'not-epub' | 'too-large' | 'download' | 'add';

// Turns an EPUB or PDF file into a book on the shelf, then opens it in the reader.
//
// Three ways in: "Add an EPUB" in the add-book sheet (the system file picker
// opens straight away), the free classics shelf or the free-books search
// (`?classic=<gutenberg id>[&title=&author=]`,
// which downloads first), and "Open in Quire" from another app (`?file=<uri>`).
// Either way the file's own title / author / ISBN decide what is offered: a book
// already on the shelf first, then catalog matches, with a search box for when
// the file's details are thin or wrong.
export default function ImportEpub() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  // classic: a Gutenberg id from Discover. file: an EPUB opened in Quire from
  // another app (app/+native-intent.tsx → Home). Neither: pick a file.
  const { classic, file: incoming, title: titleParam, author: authorParam } =
    useLocalSearchParams<{ classic?: string; file?: string; title?: string; author?: string }>();
  // Any Gutenberg book: one of the shelf's 22 (with its tidy short title), or a
  // search result, which brings its own title and author.
  const shelfClassic = classic ? CLASSICS.find((c) => String(c.id) === classic) : undefined;
  const classicBook = classic && Number(classic) > 0
    ? {
        id: Number(classic),
        title: shelfClassic?.title ?? (titleParam ? shortTitle(titleParam) : null),
        author: shelfClassic?.author ?? authorParam ?? null,
      }
    : undefined;

  const [status, setStatus] = useState<string>(classicBook ? 'Downloading from Project Gutenberg…' : 'Opening your file…');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [meta, setMeta] = useState<EpubMeta | null>(null);
  const [shelf, setShelf] = useState<UserBook[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [pdf, setPdf] = useState(false);
  const file = useRef<File | null>(null);
  const used = useRef(false);

  const alive = useRef(true);
  // A cached file nobody chose a book for is deleted on the way out.
  useEffect(() => () => {
    alive.current = false;
    if (!used.current && file.current?.exists) {
      try { file.current.delete(); } catch (e) { console.warn('[import-epub] cleanup', e); }
    }
  }, []);

  const search = async (q: string) => {
    if (!q.trim()) return;
    setSearching(true);
    try {
      setResults(await api.searchBooks(q.trim()));
    } catch (e) {
      console.warn('[import-epub] search failed', e);
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const start = async () => {
    setFailure(null);
    if (file.current?.exists && !used.current) {
      try { file.current.delete(); } catch (e) { console.warn('[import-epub] cleanup', e); }
    }
    file.current = null;
    try {
      const f = classicBook
        ? await downloadClassic(classicBook.id)
        : incoming
        ? await copyIncomingToCache(incoming)
        : await pickEpubToCache();
      if (!f) {
        router.back(); // picker cancelled
        return;
      }
      if (!alive.current) {
        // Closed mid-download/copy: the cleanup above already ran without it.
        try { f.delete(); } catch (e) { console.warn('[import-epub] cleanup', e); }
        return;
      }
      file.current = f;
      setStatus('Reading the book’s details…');
      const isPdf = isPdfFile(f.name);
      setPdf(isPdf);
      const bytes = await f.bytes();
      const m = isPdf ? readPdfMeta(bytes, f.name) : readEpubMeta(bytes);
      if (m.drm) {
        setFailure('drm');
        return;
      }
      // A classic's file says "Frankenstein; or, The modern Prometheus" by
      // "Mary Wollstonecraft Shelley". The shelf's own short title searches better.
      const info: EpubMeta = classicBook
        ? { ...m, title: classicBook.title ?? m.title, authors: classicBook.author ? [classicBook.author] : m.authors }
        : m;
      setMeta(info);

      const books = await api.getUserBooks().catch(() => [] as UserBook[]);
      setShelf(books.filter((b) => b.format !== 'audiobook' && sameBook(info, { title: b.book.title, authors: b.book.authors, isbn13: b.book.isbn13 })));

      const q = [info.title, info.authors[0]].filter(Boolean).join(' ');
      setQuery(q);
      setStatus('');
      // ISBN first (exact); fall back to title + author when it finds nothing.
      if (info.isbn13) {
        setSearching(true);
        const byIsbn = await api.searchBooks(info.isbn13).catch(() => [] as BookSearchResult[]);
        setSearching(false);
        if (byIsbn.length) {
          setResults(byIsbn);
          return;
        }
      }
      await search(q);
    } catch (e) {
      console.warn('[import-epub] failed', e);
      if (e instanceof FileTooLargeError) setFailure('too-large');
      else if (e instanceof NotAnEpubError || String((e as Error)?.message) === 'NOT_EPUB') setFailure('not-epub');
      else setFailure(classicBook ? 'download' : 'not-epub');
    }
  };

  useEffect(() => {
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (userBookId: string, source: 'shelf' | 'catalog') => {
    if (!file.current) return;
    await attachEbook(userBookId, file.current);
    used.current = true;
    track('book_added', { source: classicBook ? 'classics' : 'epub', match: source });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // Replace, not push: the reader is a root-stack route, and nothing about this
    // sheet should be underneath it.
    router.replace(`/reader/${userBookId}` as Href);
  };

  const chooseShelf = async (ub: UserBook) => {
    if (adding) return;
    setAdding(ub.id);
    try {
      await open(ub.id, 'shelf');
    } catch (e) {
      console.warn('[import-epub] attach failed', e);
      setAdding(null);
      setFailure('add');
    }
  };

  const chooseResult = async (r: BookSearchResult) => {
    if (adding) return;
    setAdding(r.googleBooksId);
    try {
      const ub = await api.addBook(r, 'ebook');
      await open(ub.id, 'catalog');
    } catch (e) {
      console.warn('[import-epub] add failed', e);
      setAdding(null);
      setFailure('add');
    }
  };

  const close = () => router.back();
  const title = classicBook ? 'Read it free' : pdf ? 'Add a PDF' : 'Add a book file';

  // ── Failures ──────────────────────────────────────────────────────────────
  if (failure) {
    const copy: Record<Failure, [string, string]> = {
      drm: ['This book is locked with DRM', 'Books bought on Kindle, Apple Books, Kobo or Google Play only open in their own apps. Quire can open DRM-free EPUBs and PDFs.'],
      'not-epub': ['That file can’t be read', 'Quire opens EPUB and PDF files. This one may be damaged or a different kind of file. Try exporting it again, or pick another.'],
      'too-large': ['That file is too big to open', `Quire opens books up to ${MAX_BOOK_MB} MB on this phone. Large scanned PDFs often go over; a smaller export of the same book will open.`],
      download: ['The download didn’t finish', 'Check your connection and try again.'],
      add: ['Couldn’t add the book', 'Check your connection and try again.'],
    };
    const [head, body] = copy[failure];
    return (
      <SheetScaffold title={title} onClose={close}>
        <View style={styles.center}>
          <Ionicons name={failure === 'drm' ? 'lock-closed-outline' : 'alert-circle-outline'} size={34} color={t.textSec} />
          <Text style={[styles.failHead, { color: t.text }]}>{head}</Text>
          <Text style={[styles.failBody, { color: t.textSec }]}>{body}</Text>
          <View style={styles.failBtn}>
            {failure === 'download' || failure === 'add' ? (
              <PrimaryButton label="Try again" onPress={failure === 'add' ? () => setFailure(null) : start} />
            ) : (failure === 'not-epub' || failure === 'too-large') && !classicBook && !incoming ? (
              <PrimaryButton label="Pick another file" onPress={start} />
            ) : (
              <PrimaryButton label="Close" variant="secondary" onPress={close} />
            )}
          </View>
        </View>
      </SheetScaffold>
    );
  }

  // ── Working ───────────────────────────────────────────────────────────────
  if (!meta) {
    return (
      <SheetScaffold title={title} onClose={close}>
        <View style={styles.center}>
          <ActivityIndicator color={t.accentText} />
          <Text style={[styles.status, { color: t.textSec }]}>{status}</Text>
        </View>
      </SheetScaffold>
    );
  }

  return (
    <SheetScaffold title={title} onClose={close} scroll>
      <View style={styles.body}>
        {/* Classics arrive already identified; the tip explains matching a FILE. */}
        {classicBook ? null : <FirstTimeTip id="import" />}
        {meta.title ? (
          <Text style={[styles.fileLine, { color: t.textSec }]} numberOfLines={2}>
            {classicBook ? 'From Project Gutenberg: ' : 'From the file: '}
            <Text style={{ color: t.text, fontFamily: FONTS.uiSemiBold }}>{meta.title}</Text>
            {meta.authors[0] ? ` · ${meta.authors[0]}` : ''}
          </Text>
        ) : null}

        {shelf.length > 0 ? (
          <View style={styles.group}>
            <Kicker>On your shelf</Kicker>
            {shelf.map((ub) => (
              <BookRow
                key={ub.id}
                title={ub.book.title}
                author={ub.book.authors.join(', ')}
                cover={ub.book.coverUrl}
                action="Read"
                busy={adding === ub.id}
                onPress={() => chooseShelf(ub)}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.group}>
          <Kicker>{shelf.length ? 'Or add it as a new book' : 'Which book is this?'}</Kicker>
          <View style={[styles.searchBar, { backgroundColor: t.bgTer, borderColor: t.border }]}>
            <Ionicons name="search" size={17} color={t.textSec} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => search(query)}
              placeholder="Search by title or author"
              placeholderTextColor={t.textTer}
              returnKeyType="search"
              accessibilityLabel="Search for this book"
              style={[styles.searchInput, { color: t.text }]}
            />
          </View>
          {searching ? (
            <ActivityIndicator color={t.accentText} style={styles.spinner} />
          ) : results && results.length === 0 ? (
            <Text style={[styles.empty, { color: t.textSec }]}>No matches. Try fewer words, or just the title.</Text>
          ) : (
            (results ?? []).slice(0, 8).map((r, i) => (
              <BookRow
                key={`${r.googleBooksId}-${i}`}
                title={r.title}
                author={[r.authors.join(', '), r.publishedYear].filter(Boolean).join(' · ')}
                cover={r.coverUrl}
                action="Add"
                busy={adding === r.googleBooksId}
                onPress={() => chooseResult(r)}
              />
            ))
          )}
        </View>
      </View>
    </SheetScaffold>
  );
}

function BookRow({ title, author, cover, action, busy, onPress }: {
  title: string; author: string; cover: string | null; action: string; busy: boolean; onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={`${action} ${title}${author ? `, ${author}` : ''}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <BookCover url={cover} title={title} width={44} />
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={2}>{title}</Text>
        {author ? <Text style={[styles.rowAuthor, { color: t.textSec }]} numberOfLines={1}>{author}</Text> : null}
      </View>
      {busy ? (
        <ActivityIndicator color={t.accentText} />
      ) : (
        <View style={[styles.pill, { borderColor: t.accent }]}>
          <Text style={[styles.pillText, { color: t.accentText }]}>{action}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 36, paddingHorizontal: 12 },
  status: { fontFamily: FONTS.uiMedium, fontSize: 14 },
  failHead: { fontFamily: FONTS.serifBold, fontSize: 20, textAlign: 'center' },
  failBody: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 320 },
  failBtn: { alignSelf: 'stretch', marginTop: 8 },

  body: { gap: 18, paddingBottom: 12 },
  fileLine: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  group: { gap: 10 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 48,
    borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15, padding: 0 },
  spinner: { paddingVertical: 20 },
  empty: { fontFamily: FONTS.uiRegular, fontSize: 14, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 15, lineHeight: 19 },
  rowAuthor: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: RADIUS.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: FONTS.uiBold, fontSize: 13 },
});
