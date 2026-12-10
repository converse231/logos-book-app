import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, AppState, BackHandler, Platform, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { FONTS, PALETTE, RADIUS } from '@/theme/tokens';
import { DURATION, EASE } from '@/theme/motion';
import { useApi } from '@/services/ApiContext';
import type { Annotation, HighlightColor, UserBook } from '@/services/types';
import { useSessionStore } from '@/stores/sessionStore';
import { enqueueSession, sendOrQueue } from '@/lib/sessionQueue';
import { track } from '@/lib/analytics';
import { startReadingActivity, endReadingActivity } from '@/lib/liveActivity';
import { EpubView, type EpubViewHandle, type ReaderLocation, type TocEntry } from '@/components/reader/EpubView';
import {
  DEFAULT_PREFS,
  FONT_SIZES,
  READER_FONTS,
  READER_THEMES,
  getEbook,
  loadReaderPrefs,
  removeEbook,
  saveEbookPosition,
  saveReaderPrefs,
  type LocalEbook,
  type ReaderFontKey,
  type ReaderPrefs,
  type ReaderThemeKey,
} from '@/lib/reader/ebooks';
import { markActivity, onLocation, pauseRead, resumeRead, startRead, summarize, type ReadState } from '@/lib/reader/readSession';
import { clearReadSnapshot, readerSession, saveReadSnapshot, type ReaderBook } from '@/lib/reader/readRecovery';
import { finishBook } from '@/components/library/bookProgress';
import { AnnotationList, HIGHLIGHT_COLORS, NoteSheet, SelectionBar } from '@/components/reader/ReaderPanels';
import { ReaderGuide } from '@/components/reader/ReaderGuide';
import { hasSeenTip, markTipSeen } from '@/lib/tips';

/** Closing the book this far in asks whether it's finished. */
const FINISH_AT = 0.97;

// The in-app EPUB reader: a root Stack route above the tabs, like the session
// tracker, so nothing else on screen competes with the page.
//
// The page is the whole screen. A quiet footer always shows the chapter and how
// far in you are; tapping the middle of the page brings up the controls (close,
// contents, type and theme), and they go away again on the next page turn.
// Reader themes are the reader's own and deliberately ignore the app's theme: a
// night page at 1am is a reading choice, not a system setting.
//
// TRACKING (owner decision: ask first). On open the reader is asked "Track this
// read?". Yes starts a session counted by lib/reader/readSession (active time,
// forward page steps, a pace cap); closing the book sends it through
// sendOrQueue → complete_session like any timed session, so streak, XP and
// fireflies stay server-decided, and the usual celebration follows.
export default function Reader() {
  const { userBookId } = useLocalSearchParams<{ userBookId: string }>();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const view = useRef<EpubViewHandle>(null);
  // A page can take longer than the screen timeout (often 30 s on Android), and
  // the screen going off also stopped the tracked clock.
  useKeepAwake();

  const [ebook, setEbook] = useState<LocalEbook | null | undefined>(undefined);
  const [ub, setUb] = useState<UserBook | null | undefined>(undefined);
  const [prefs, setPrefs] = useState<ReaderPrefs | null>(null);
  const [title, setTitle] = useState('');
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [opened, setOpened] = useState(false);
  // PDFs are fixed pages: the type can't change size (the Aa panel says so).
  const [isPdf, setIsPdf] = useState(false);
  // "How reading works", first open only (and from the Aa panel).
  const [guide, setGuide] = useState(false);
  const [loc, setLoc] = useState<ReaderLocation | null>(null);
  const [chrome, setChrome] = useState(true);
  const [panel, setPanel] = useState<'none' | 'type' | 'toc'>('none');
  const [failure, setFailure] = useState<'drm' | 'open' | null>(null);
  const [tracking, setTracking] = useState<'ask' | 'on' | 'off' | null>(null);
  const [saving, setSaving] = useState(false);
  // Bookmarks + highlights (public.book_annotations), the live text selection,
  // and the bookmark on the visible page, if any.
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selection, setSelection] = useState<{ cfi: string; text: string } | null>(null);
  const [bookmarkHere, setBookmarkHere] = useState<string | null>(null);
  const [tocTab, setTocTab] = useState<'contents' | 'bookmarks' | 'highlights'>('contents');
  const [copied, setCopied] = useState(false);

  const lastLoc = useRef<ReaderLocation | null>(null);
  const read = useRef<ReadState | null>(null);
  const finishing = useRef(false);
  const leaving = useRef(false); // router.back() once, however many taps
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    getEbook(userBookId).then((e) => alive && setEbook(e));
    loadReaderPrefs().then((p) => alive && setPrefs(p));
    api.getUserBook(userBookId)
      .then((b) => {
        if (!alive) return;
        setUb(b);
        setTitle(b.book.title);
      })
      .catch(() => alive && setUb(null)); // offline: still readable, just untracked
    return () => { alive = false; };
  }, [api, userBookId]);

  // Where to open: the newer of this phone's position and the synced one, so a
  // book read on another device opens where it was left. Fixed once, so a later
  // re-render can't reopen the book.
  const startCfi = useRef<string | null | undefined>(undefined);
  if (startCfi.current === undefined && ebook && ub !== undefined) {
    const serverAt = ub?.ebookPositionAt ? Date.parse(ub.ebookPositionAt) : 0;
    const localAt = ebook.positionAt ?? 0;
    startCfi.current = ub?.ebookCfi && serverAt > localAt ? ub.ebookCfi : ebook.cfi;
  }

  // What a session (and the recovery snapshot) needs to know about the book.
  const readerBook = useMemo<ReaderBook | null>(
    () =>
      ub
        ? {
            userBookId: ub.id,
            bookId: ub.book.id,
            format: ub.format,
            title: ub.book.title,
            coverUrl: ub.book.coverUrl,
            author: ub.book.authors.join(', ') || null,
            pageLength: ub.pageCountOverride ?? ub.book.pageCount ?? null,
            currentPage: ub.currentPage,
          }
        : null,
    [ub],
  );

  // The read is snapshotted as it goes, so a killed app can still save it
  // (lib/reader/readRecovery). Immediately when backgrounding, debounced while reading.
  const snapshotNow = useCallback(() => {
    if (snapTimer.current) clearTimeout(snapTimer.current);
    if (read.current && readerBook && !finishing.current) saveReadSnapshot(readerBook, read.current);
  }, [readerBook]);
  const snapshotSoon = useCallback(() => {
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(snapshotNow, 1000);
  }, [snapshotNow]);

  const p = prefs ?? DEFAULT_PREFS;
  const theme = READER_THEMES[p.theme];
  const style = useMemo(
    () => ({
      fg: theme.fg,
      bg: theme.bg,
      link: theme.link,
      dark: theme.dark,
      fontSize: p.fontSize,
      lineHeight: 1.55,
      fontFamily: READER_FONTS[p.font].css,
    }),
    [theme, p.fontSize, p.font],
  );

  const updatePrefs = (patch: Partial<ReaderPrefs>) => {
    Haptics.selectionAsync();
    const next = { ...p, ...patch };
    setPrefs(next);
    saveReaderPrefs(next);
  };

  // ── Position: saved here a beat after the page settles, synced less often ──
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingServer = useRef<{ cfi: string; fraction: number } | null>(null);
  const flushServer = useCallback(() => {
    if (serverTimer.current) clearTimeout(serverTimer.current);
    const pos = pendingServer.current;
    pendingServer.current = null;
    if (!pos) return;
    // Best-effort: until 20261208000000_ebook_position is applied, or offline,
    // this fails and the position simply stays on this phone.
    api.saveReadingPosition(userBookId, pos.cfi, pos.fraction).catch((e) => console.warn('[reader] position not synced', e));
  }, [api, userBookId]);

  // The pending 800 ms local save, run now (closing, backgrounding): cancelling
  // it reopened the book a page back.
  const flushLocal = useCallback(() => {
    if (!localTimer.current) return;
    clearTimeout(localTimer.current);
    localTimer.current = null;
    const l = lastLoc.current;
    if (l) saveEbookPosition(userBookId, l.cfi, l.fraction);
  }, [userBookId]);

  const firstCfi = useRef<string | null>(null);
  // With TalkBack/VoiceOver the chrome holds the page-turn buttons, so turning a
  // page must not hide them.
  const screenReader = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then((on) => { screenReader.current = on; });
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (on) => { screenReader.current = on; });
    return () => sub.remove();
  }, []);
  const onRelocate = useCallback((l: ReaderLocation) => {
    setLoc(l);
    setBookmarkHere(l.bookmark ?? null);
    lastLoc.current = l;
    if (read.current) {
      read.current = onLocation(read.current, Date.now(), l.loc, l.locTotal, l.fraction);
      snapshotSoon();
    }
    if (firstCfi.current == null) firstCfi.current = l.cfi;
    // The controls start visible so a first-time reader can find them, and step
    // aside on the first real page turn.
    else if (l.cfi !== firstCfi.current && !screenReader.current) setChrome(false);
    if (localTimer.current) clearTimeout(localTimer.current);
    localTimer.current = setTimeout(() => saveEbookPosition(userBookId, l.cfi, l.fraction), 800);
    pendingServer.current = { cfi: l.cfi, fraction: l.fraction };
    if (serverTimer.current) clearTimeout(serverTimer.current);
    serverTimer.current = setTimeout(flushServer, 5000);
  }, [userBookId, flushServer, snapshotSoon]);

  // ── Tracking ──────────────────────────────────────────────────────────────
  const startTracking = useCallback(() => {
    const l = lastLoc.current;
    read.current = startRead(Date.now(), l?.loc ?? null, l?.locTotal ?? null, l?.fraction ?? 0);
    setTracking('on');
    snapshotNow();
    if (ub) {
      startReadingActivity({
        bookTitle: ub.book.title,
        coverUrl: ub.book.coverUrl,
        format: ub.format,
        startedAtMs: Date.now(),
        startPage: ub.currentPage,
        pageCount: ub.pageCountOverride ?? ub.book.pageCount,
      });
    }
  }, [ub, snapshotNow]);

  // Backgrounding stops the clock; it restarts when the app comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (read.current) read.current = resumeRead(read.current, Date.now());
      } else {
        if (read.current) read.current = pauseRead(read.current, Date.now());
        // The moment iOS may kill the app: the snapshot has to be current now.
        snapshotNow();
        flushLocal();
        flushServer();
      }
    });
    return () => sub.remove();
  }, [flushServer, snapshotNow, flushLocal]);

  useEffect(() => () => {
    flushLocal();
    if (snapTimer.current) clearTimeout(snapTimer.current);
    flushServer();
    endReadingActivity();
  }, [flushServer, flushLocal]);

  /**
   * Sends the session if there is one worth sending. True when it navigated away.
   * `markFinished` moves the read to the book's last page (keeping the pages
   * counted) and marks the book finished once the session is in.
   */
  const finish = async (markFinished: boolean): Promise<boolean> => {
    flushServer();
    const s = read.current;
    if (!s || !ub || !readerBook || finishing.current) {
      endReadingActivity();
      return false;
    }
    finishing.current = true;
    read.current = null;
    if (snapTimer.current) clearTimeout(snapTimer.current);
    endReadingActivity();
    const pageLength = readerBook.pageLength;
    const end = Date.now();
    let sum = summarize(s, end, pageLength, ub.currentPage);
    if (!sum.qualifies) {
      await clearReadSnapshot(); // under a minute: not a session
      return false;
    }
    if (markFinished && pageLength && sum.endPage < pageLength) {
      const shift = pageLength - sum.endPage;
      sum = { ...sum, startPage: sum.startPage + shift, endPage: pageLength };
    }

    // Queue it BEFORE dropping the snapshot and before the network: a send that
    // stalls and is swiped away must not lose the read. The queued copy is
    // harmless once the send succeeds (complete_session dedupes on client_uuid).
    const session = readerSession(readerBook, sum, end);
    await enqueueSession(session);
    await clearReadSnapshot();

    setSaving(true);
    try {
      const result = await sendOrQueue(api, session);
      if (result) {
        if (markFinished) await finishBook(api, ub.id, null, null);
        track('session_completed', {
          format: ub.format,
          pagesRead: result.pagesRead,
          durationSeconds: result.durationSeconds,
          isPersonalBest: result.isPersonalBest,
          xpGained: result.xpGained,
          source: 'reader',
        });
        // The celebration and the share card read the book from the session store.
        const store = useSessionStore.getState();
        store.startSession({
          userBookId: ub.id,
          bookId: ub.book.id,
          bookTitle: ub.book.title,
          coverUrl: ub.book.coverUrl,
          format: ub.format,
          startedAtMs: end - sum.activeMs,
          startPage: sum.startPage,
          pageCount: pageLength,
          author: ub.book.authors.join(', ') || null,
        });
        store.setResult(result);
        router.replace(`/(modals)/session-complete?finished=${markFinished ? '1' : '0'}` as Href);
        return true;
      }
      if (markFinished) await finishBook(api, ub.id, null, null);
      Alert.alert('Saved offline', "You're offline, so we saved this read. It'll sync, with your streak and XP, once you're back online.");
      return false;
    } catch (e: any) {
      // Only a server verdict lands here (sendOrQueue queues outages).
      console.warn('[reader] session rejected', e);
      Alert.alert("Couldn't save this read", e?.message ?? 'Please try again later.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const leave = async (markFinished: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    if (await finish(markFinished)) return;
    // No session to carry it (untracked, or under a minute): mark it directly,
    // with progress at the last page.
    if (markFinished && ub) {
      await finishBook(api, ub.id, null, null);
      if (readerBook?.pageLength) {
        api.updateCurrentPage(ub.id, readerBook.pageLength).catch((e) => console.warn('[reader] progress not saved', e));
      }
    }
    router.back();
  };

  // Closing near the end asks once whether the book is finished.
  const close = () => {
    if (saving || finishing.current) return;
    const fraction = lastLoc.current?.fraction ?? 0;
    if (ub && ub.status !== 'finished' && fraction >= FINISH_AT) {
      Alert.alert('Finished the book?', `You're ${Math.round(fraction * 100)}% through ${ub.book.title}.`, [
        { text: 'Not yet', style: 'cancel', onPress: () => leave(false) },
        { text: 'Mark finished', onPress: () => leave(true) },
      ]);
      return;
    }
    leave(false);
  };

  // Android's back button: put away whatever is open first, else close the book
  // the same way (and save the read). Only while the reader is FOCUSED: a modal
  // over it (the quote composer) must get its own back, or back ended the read
  // and popped the modal instead, leaving the reader unable to close.
  const onBack = useRef(() => {});
  onBack.current = () => {
    if (selection) {
      view.current?.clearSelection();
      setSelection(null);
    } else if (panel !== 'none') setPanel('none');
    else if (guide) {
      setGuide(false);
      markTipSeen('reader');
    } else close();
  };
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  const onError = useCallback((code: string) => {
    if (code === 'drm') setFailure('drm');
    // A runtime error before the book opened means it never will: say so
    // instead of leaving "Opening…" up forever.
    else if (code === 'open' || code === 'read' || (code === 'runtime' && !opened)) setFailure('open');
  }, [opened]);

  // ── Bookmarks + highlights ────────────────────────────────────────────────
  useEffect(() => {
    if (!ub) return;
    let alive = true;
    api.getAnnotations(ub.id)
      .then((list) => alive && setAnnotations(list))
      .catch((e) => console.warn('[reader] annotations not loaded', e));
    return () => { alive = false; };
  }, [api, ub]);

  // The page draws highlights and spots bookmarks; keep it in step with the list.
  useEffect(() => {
    if (!opened) return;
    view.current?.setAnnotations({
      highlights: annotations.filter((a) => a.kind === 'highlight').map((a) => ({ value: a.cfi, color: HIGHLIGHT_COLORS[a.color] })),
      bookmarks: annotations.filter((a) => a.kind === 'bookmark').map((a) => a.cfi),
    });
  }, [annotations, opened]);

  // Shown at once, saved in the background, taken back if the save fails. A note
  // (from the selection bar's Note) is written once the highlight has an id.
  // What happened to a not-yet-saved annotation while its insert was in flight:
  // removed (delete the row once it exists) or given a new note (send that one).
  const tmpChanges = useRef(new Map<string, { removed?: boolean; note?: string | null }>());
  const addAnnotation = (draft: Omit<Annotation, 'id' | 'createdAt' | 'note'>, failTitle: string, firstNote: string | null = null) => {
    const temp: Annotation = { ...draft, note: firstNote, id: `tmp-${Date.now()}`, createdAt: new Date().toISOString() };
    setAnnotations((list) => [...list, temp]);
    api.addAnnotation(draft)
      .then(async (saved) => {
        const change = tmpChanges.current.get(temp.id);
        tmpChanges.current.delete(temp.id);
        if (change?.removed) {
          api.deleteAnnotation(saved.id).catch((e) => console.warn('[reader] removed annotation still saved', e));
          return;
        }
        const note = change && 'note' in change ? change.note ?? null : firstNote;
        setAnnotations((list) => list.map((a) => (a.id === temp.id ? { ...saved, note } : a)));
        if (!note) return;
        try {
          await api.setAnnotationNote(saved.id, note);
        } catch (e) {
          console.warn('[reader] note not saved', e);
          setAnnotations((list) => list.map((a) => (a.id === saved.id ? { ...a, note: null } : a)));
          Alert.alert('The highlight is saved, the note isn’t', 'Tap the highlight to try the note again.');
        }
      })
      .catch((e) => {
        console.warn('[reader] annotation not saved', e);
        setAnnotations((list) => list.filter((a) => a.id !== temp.id));
        Alert.alert(failTitle, 'Check your connection and try again.');
      });
  };

  const removeAnnotation = (a: Annotation) => {
    setAnnotations((list) => list.filter((x) => x.id !== a.id));
    if (a.id.startsWith('tmp-')) {
      tmpChanges.current.set(a.id, { ...tmpChanges.current.get(a.id), removed: true });
      return;
    }
    api.deleteAnnotation(a.id).catch((e) => {
      console.warn('[reader] annotation not removed', e);
      setAnnotations((list) => [...list, a]);
      Alert.alert('Couldn’t remove it', 'Check your connection and try again.');
    });
  };

  const toggleBookmark = () => {
    if (!ub || !loc) return;
    Haptics.selectionAsync();
    if (bookmarkHere) {
      const found = annotations.find((a) => a.kind === 'bookmark' && a.cfi === bookmarkHere);
      setBookmarkHere(null);
      if (found) removeAnnotation(found);
      return;
    }
    if (!loc.startCfi) return;
    setBookmarkHere(loc.startCfi);
    addAnnotation(
      { userBookId: ub.id, kind: 'bookmark', cfi: loc.startCfi, text: null, color: 'yellow', chapter: loc.tocLabel, fraction: loc.fraction },
      'Couldn’t save the bookmark',
    );
  };

  const highlightSelection = (color: HighlightColor) => {
    if (!ub || !selection) return;
    Haptics.selectionAsync();
    addAnnotation(
      { userBookId: ub.id, kind: 'highlight', cfi: selection.cfi, text: selection.text, color, chapter: loc?.tocLabel ?? null, fraction: loc?.fraction ?? null },
      'Couldn’t save the highlight',
    );
    view.current?.clearSelection();
    setSelection(null);
  };

  // ── Notes ──
  // Either a new highlight from the selection (Note on the selection bar) or an
  // existing highlight's note being written or changed.
  const [noteFor, setNoteFor] = useState<
    | { kind: 'selection'; cfi: string; text: string }
    | { kind: 'highlight'; annotation: Annotation }
    | null
  >(null);

  const saveNote = (raw: string) => {
    const note = raw.trim() || null;
    const target = noteFor;
    setNoteFor(null);
    if (!target || !ub) return;
    Haptics.selectionAsync();
    if (target.kind === 'selection') {
      addAnnotation(
        { userBookId: ub.id, kind: 'highlight', cfi: target.cfi, text: target.text, color: 'yellow', chapter: loc?.tocLabel ?? null, fraction: loc?.fraction ?? null },
        'Couldn’t save the highlight',
        note,
      );
      view.current?.clearSelection();
      setSelection(null);
      return;
    }
    const a = target.annotation;
    if ((a.note ?? null) === note) return;
    setAnnotations((list) => list.map((x) => (x.id === a.id ? { ...x, note } : x)));
    if (a.id.startsWith('tmp-')) {
      // written once the highlight is saved
      tmpChanges.current.set(a.id, { ...tmpChanges.current.get(a.id), note });
      return;
    }
    api.setAnnotationNote(a.id, note).catch((e) => {
      console.warn('[reader] note not saved', e);
      setAnnotations((list) => list.map((x) => (x.id === a.id ? { ...x, note: a.note } : x)));
      Alert.alert('Couldn’t save the note', 'Check your connection and try again.');
    });
  };

  // A passage as a quote share card (the share composer's quote mode).
  const shareQuote = (text: string) => {
    Haptics.selectionAsync();
    view.current?.clearSelection();
    setSelection(null);
    router.push({
      pathname: '/(modals)/share-card',
      params: {
        quote: text.slice(0, 1000),
        title: ub?.book.title ?? title,
        author: ub?.book.authors.join(', ') ?? '',
        cover: ub?.book.coverUrl ?? '',
        format: ub?.format ?? 'ebook',
      },
    } as unknown as Href);
  };

  const copyText = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.warn('[reader] copy failed', e);
    }
  };

  const onAnnotationTap = (cfi: string) => {
    const h = annotations.find((a) => a.kind === 'highlight' && a.cfi === cfi);
    if (!h) return;
    const snippet = (h.text ?? '').length > 140 ? `${(h.text ?? '').slice(0, 140)}…` : h.text ?? '';
    const note = { text: h.note ? 'Edit note' : 'Add a note', onPress: () => setNoteFor({ kind: 'highlight', annotation: h }) };
    const share = { text: 'Share as a quote', onPress: () => shareQuote(h.text ?? '') };
    const copy = { text: 'Copy', onPress: () => copyText(h.text ?? '') };
    const remove = { text: 'Remove highlight', style: 'destructive' as const, onPress: () => removeAnnotation(h) };
    const body = h.note ? `${snippet}\n\nYour note: ${h.note}` : snippet;
    if (Platform.OS === 'android') {
      // Android's dialog keeps only three buttons and drops the rest silently
      // (Remove used to vanish). Back / tapping outside is the cancel.
      Alert.alert('Highlight', body, [
        note,
        { text: 'Share or copy…', onPress: () => Alert.alert('Highlight', undefined, [share, copy], { cancelable: true }) },
        remove,
      ], { cancelable: true });
      return;
    }
    Alert.alert('Highlight', body, [note, share, copy, remove, { text: 'Cancel', style: 'cancel' }]);
  };

  const removeFile = () => {
    Alert.alert('Remove this file?', 'The file is deleted from this phone. Your book, sessions and stats stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          read.current = null; // removing the file is not a reading session
          await clearReadSnapshot();
          await removeEbook(userBookId);
          router.back();
        },
      },
    ]);
  };

  const pct = loc ? Math.round(loc.fraction * 100) : 0;
  const where = loc?.pageLabel
    ? `p. ${loc.pageLabel}${isPdf && loc.locTotal ? ` of ${loc.locTotal}` : ''}`
    : `${pct}%`;
  const fade = (ms: number) => (reduce ? undefined : FadeIn.duration(ms).easing(EASE.out));
  const fadeOut = reduce ? undefined : FadeOut.duration(DURATION.quick);

  // ── Not openable ──────────────────────────────────────────────────────────
  if (failure || ebook === null) {
    const drm = failure === 'drm';
    return (
      <View style={[styles.root, styles.center, { backgroundColor: theme.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <StatusBar style={theme.dark ? 'light' : 'dark'} />
        <Ionicons name={drm ? 'lock-closed-outline' : 'alert-circle-outline'} size={40} color={theme.fg} />
        <Text style={[styles.failTitle, { color: theme.fg }]}>
          {ebook === null ? 'No file for this book yet' : drm ? 'This book is locked with DRM' : "This file couldn't be opened"}
        </Text>
        <Text style={[styles.failBody, { color: theme.muted }]}>
          {ebook === null
            ? 'Import a DRM-free EPUB or a PDF from the book page.'
            : drm
            ? 'Books bought on Kindle, Apple Books, Kobo or Google Play are locked to their own apps. Quire can open DRM-free EPUBs, like Project Gutenberg books or files from publishers that sell without DRM.'
            : 'It may be damaged, or not really an EPUB or PDF. Try importing it again.'}
        </Text>
        <View style={styles.failActions}>
          {ebook ? <ReaderButton label="Remove file" onPress={removeFile} theme={theme} /> : null}
          <ReaderButton label="Close" onPress={() => router.back()} theme={theme} primary />
        </View>
      </View>
    );
  }

  const ready = !!ebook && !!prefs && ub !== undefined;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <StatusBar style={theme.dark ? 'light' : 'dark'} hidden={!chrome} animated />

      <View style={[styles.page, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 26 }]}>
        {ready ? (
          <EpubView
            ref={view}
            fileUri={ebook!.fileUri}
            name={ebook!.name}
            initialCfi={startCfi.current ?? null}
            style={style}
            onOpened={(m) => {
              setOpened(true);
              setIsPdf(m.isPdf);
              setToc(m.toc);
              if (!title && m.title) setTitle(m.title);
              // Reopened after the web process was restarted: the read and the
              // answer to "Track this read?" carry on as they were.
              if (opened) return;
              // Untracked when the book can't be found on the server (offline).
              if (!ub) setTracking('off');
              else if (p.autoTrack) startTracking();
              else setTracking('ask');
              hasSeenTip('reader').then((seen) => !seen && setGuide(true));
            }}
            onRelocate={onRelocate}
            onMiddleTap={() => {
              if (read.current) read.current = markActivity(read.current, Date.now());
              setChrome((c) => !c);
            }}
            onError={onError}
            onSelection={(sel) => {
              setSelection(sel);
              // The selection bar takes the bottom of the screen; the chrome steps aside.
              if (sel) setChrome(false);
            }}
            onAnnotationTap={onAnnotationTap}
            onBookmark={setBookmarkHere}
          />
        ) : null}
        {!opened ? (
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
            <Text style={[styles.loading, { color: theme.muted }]}>Opening…</Text>
          </View>
        ) : null}
      </View>

      {/* Always on: where you are, so the controls can stay out of the way. */}
      <View style={[styles.footer, { bottom: insets.bottom + 4 }]} pointerEvents="none">
        {tracking === 'on' ? (
          <View style={styles.trackDot} accessible accessibilityLabel="Tracking this read" />
        ) : null}
        <Text style={[styles.footText, { color: theme.muted, flex: 1 }]} numberOfLines={1}>
          {loc?.tocLabel ?? ''}
        </Text>
        <Text style={[styles.footText, { color: theme.muted }]}>{opened ? where : ''}</Text>
      </View>

      {/* Owner decision: ask before tracking. One question, then out of the way. */}
      {tracking === 'ask' && !selection && !guide ? (
        <Animated.View
          entering={fade(DURATION.base)}
          exiting={fadeOut}
          style={[styles.ask, { bottom: insets.bottom + 34, backgroundColor: theme.chrome, borderColor: theme.fg + '33' }]}
        >
          <Text style={[styles.askTitle, { color: theme.fg }]}>Track this read?</Text>
          <Text style={[styles.askBody, { color: theme.muted }]}>
            Quire times it and counts your pages toward your streak. Nothing is recorded if you say no.
          </Text>
          <View style={styles.askRow}>
            <Pressable
              onPress={() => { Haptics.selectionAsync(); setTracking('off'); }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.askBtn, { borderColor: theme.fg + '55' }, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.askBtnText, { color: theme.fg }]}>Not now</Text>
            </Pressable>
            <Pressable
              onPress={() => { Haptics.selectionAsync(); startTracking(); }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.askBtn, styles.askPrimary, pressed && { opacity: 0.8 }]}
            >
              <Text style={[styles.askBtnText, { color: PALETTE.onAccent }]}>Track</Text>
            </Pressable>
          </View>
          <Pressable
            onPress={() => { updatePrefs({ autoTrack: true }); startTracking(); }}
            accessibilityRole="button"
            hitSlop={8}
            style={styles.askAlways}
          >
            <Text style={[styles.askAlwaysText, { color: theme.link }]}>Always track books I read here</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {chrome ? (
        <>
          <Animated.View
            entering={fade(DURATION.quick)}
            exiting={fadeOut}
            style={[styles.topBar, { paddingTop: insets.top + 6, backgroundColor: theme.chrome, borderBottomColor: theme.fg + '22' }]}
          >
            <RoundButton icon="close" label={tracking === 'on' ? 'Close book and save this read' : 'Close book'} onPress={close} theme={theme} />
            <Text style={[styles.title, { color: theme.fg }]} numberOfLines={1}>{title}</Text>
            <RoundButton
              icon={bookmarkHere ? 'bookmark' : 'bookmark-outline'}
              label={bookmarkHere ? 'Remove bookmark from this page' : 'Bookmark this page'}
              onPress={toggleBookmark}
              theme={theme}
              disabled={!opened || !ub}
            />
            <RoundButton icon="list" label="Contents, bookmarks and highlights" onPress={() => { setTocTab(toc.length ? 'contents' : 'bookmarks'); setPanel('toc'); }} theme={theme} disabled={!opened} />
            <RoundButton icon="text" label="Type and theme" onPress={() => setPanel(panel === 'type' ? 'none' : 'type')} theme={theme} />
          </Animated.View>

          <Animated.View
            entering={fade(DURATION.quick)}
            exiting={fadeOut}
            style={[styles.bottomBar, { paddingBottom: insets.bottom + 30, backgroundColor: theme.chrome, borderTopColor: theme.fg + '22' }]}
          >
            {panel === 'type' ? <TypePanel
                prefs={p}
                onChange={updatePrefs}
                theme={theme}
                fixedPages={isPdf}
                onGuide={() => { setPanel('none'); setChrome(false); setGuide(true); }}
              /> : null}
            <View style={styles.navRow}>
              {/* Page turns as buttons too: screen readers can't tap the page edges. */}
              <RoundButton icon="chevron-back" label="Previous page" onPress={() => view.current?.left()} theme={theme} />
              <View style={styles.progressCol}>
                <View style={[styles.track, { backgroundColor: theme.fg + '22' }]}>
                  <View style={[styles.fill, { width: `${pct}%`, backgroundColor: theme.link }]} />
                </View>
                <Text style={[styles.progressText, { color: theme.muted }]} numberOfLines={1}>
                  {pct}% through
                  {loc?.sectionMinutesLeft != null && loc.sectionMinutesLeft >= 1
                    ? ` · ${Math.round(loc.sectionMinutesLeft)} min left in chapter`
                    : ''}
                </Text>
              </View>
              <RoundButton icon="chevron-forward" label="Next page" onPress={() => view.current?.right()} theme={theme} />
            </View>
          </Animated.View>
        </>
      ) : null}

      {/* Over a text selection: highlight, quote card, copy. */}
      {selection && !saving && !noteFor ? (
        <SelectionBar
          theme={theme}
          bottom={insets.bottom + 34}
          onHighlight={highlightSelection}
          onNote={() => { Haptics.selectionAsync(); setNoteFor({ kind: 'selection', cfi: selection.cfi, text: selection.text }); }}
          onQuote={() => shareQuote(selection.text)}
          onCopy={() => copyText(selection.text)}
          copied={copied}
        />
      ) : null}

      <NoteSheet
        visible={!!noteFor}
        passage={noteFor?.kind === 'selection' ? noteFor.text : noteFor?.annotation.text ?? ''}
        initial={noteFor?.kind === 'highlight' ? noteFor.annotation.note ?? '' : ''}
        color={noteFor?.kind === 'highlight' ? HIGHLIGHT_COLORS[noteFor.annotation.color] : undefined}
        theme={theme}
        onSave={saveNote}
        onClose={() => setNoteFor(null)}
      />

      {guide ? (
        <ReaderGuide
          theme={theme}
          isPdf={isPdf}
          bottom={insets.bottom}
          onDone={() => { setGuide(false); markTipSeen('reader'); }}
        />
      ) : null}

      {saving ? (
        <View style={[StyleSheet.absoluteFill, styles.center, styles.savingScrim]}>
          <View style={[styles.savingCard, { backgroundColor: theme.chrome }]}>
            <ActivityIndicator color={theme.link} />
            <Text style={[styles.savingText, { color: theme.fg }]}>Saving your read…</Text>
          </View>
        </View>
      ) : null}

      <Modal visible={panel === 'toc'} transparent animationType="fade" onRequestClose={() => setPanel('none')}>
        <View style={styles.scrim}>
          {/* Scrim as a SIBLING of the sheet, so VoiceOver can reach the list. */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPanel('none')} accessibilityRole="button" accessibilityLabel="Close contents" />
          <View style={[styles.tocSheet, { backgroundColor: theme.chrome, paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.tabs} accessibilityRole="tablist">
              {([
                ['contents', 'Contents'],
                ['bookmarks', `Bookmarks${annotations.some((a) => a.kind === 'bookmark') ? ` ${annotations.filter((a) => a.kind === 'bookmark').length}` : ''}`],
                ['highlights', `Highlights${annotations.some((a) => a.kind === 'highlight') ? ` ${annotations.filter((a) => a.kind === 'highlight').length}` : ''}`],
              ] as const).map(([key, label]) => {
                const on = tocTab === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setTocTab(key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={[styles.tab, { borderBottomColor: on ? theme.link : 'transparent' }]}
                  >
                    <Text style={[styles.tabText, { color: on ? theme.fg : theme.muted }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {tocTab !== 'contents' ? (
              <AnnotationList
                kind={tocTab === 'bookmarks' ? 'bookmark' : 'highlight'}
                items={annotations.filter((a) => a.kind === (tocTab === 'bookmarks' ? 'bookmark' : 'highlight'))}
                theme={theme}
                onOpen={(a) => {
                  Haptics.selectionAsync();
                  view.current?.goTo(a.cfi);
                  setPanel('none');
                }}
                onDelete={removeAnnotation}
              />
            ) : (
            <FlatList
              data={toc}
              keyExtractor={(item, i) => `${i}-${item.href}`}
              renderItem={({ item }) => {
                const current = item.label === loc?.tocLabel;
                return (
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync();
                      view.current?.goTo(item.href);
                      setPanel('none');
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: current }}
                    style={({ pressed }) => [styles.tocRow, { paddingLeft: 20 + item.depth * 16 }, pressed && { opacity: 0.6 }]}
                  >
                    <Text style={[styles.tocLabel, { color: current ? theme.link : theme.fg }]} numberOfLines={2}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              }}
              ListFooterComponent={
                <Pressable onPress={removeFile} accessibilityRole="button" style={styles.removeRow}>
                  <Text style={[styles.removeText, { color: theme.muted }]}>Remove this file from Quire</Text>
                </Pressable>
              }
            />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

type ReaderTheme = (typeof READER_THEMES)[ReaderThemeKey];

function RoundButton({ icon, label, onPress, theme, disabled }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; theme: ReaderTheme; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.round, { borderColor: theme.fg + '33' }, (pressed || disabled) && { opacity: 0.45 }]}
    >
      <Ionicons name={icon} size={20} color={theme.fg} />
    </Pressable>
  );
}

function ReaderButton({ label, onPress, theme, primary }: { label: string; onPress: () => void; theme: ReaderTheme; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.readerBtn,
        { borderColor: theme.fg, backgroundColor: primary ? theme.fg : 'transparent' },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[styles.readerBtnText, { color: primary ? theme.bg : theme.fg }]}>{label}</Text>
    </Pressable>
  );
}

function TypePanel({ prefs, onChange, theme, fixedPages, onGuide }: {
  prefs: ReaderPrefs; onChange: (p: Partial<ReaderPrefs>) => void; theme: ReaderTheme; fixedPages: boolean; onGuide: () => void;
}) {
  const i = Math.max(0, FONT_SIZES.indexOf(prefs.fontSize));
  return (
    <View style={styles.typePanel}>
      <View style={styles.optRow}>
        {(Object.keys(READER_THEMES) as ReaderThemeKey[]).map((k) => {
          const th = READER_THEMES[k];
          const on = prefs.theme === k;
          return (
            <Pressable
              key={k}
              onPress={() => onChange({ theme: k })}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${th.label} theme`}
              style={[styles.themeChip, { backgroundColor: th.bg, borderColor: on ? theme.link : th.fg + '44', borderWidth: on ? 2.5 : 1 }]}
            >
              <Text style={[styles.themeChipText, { color: th.fg }]}>{th.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {/* A PDF's type is part of the page: themes apply, and pinch zooms (scripts/reader/page.js). */}
      {fixedPages ? (
        <Text style={[styles.autoText, { color: theme.muted }]}>
          This is a PDF, so its type size is fixed. Pinch a page to zoom in, drag to move around.
        </Text>
      ) : (
        <>
      <View style={styles.optRow}>
        <Pressable
          onPress={() => i > 0 && onChange({ fontSize: FONT_SIZES[i - 1] })}
          disabled={i === 0}
          accessibilityRole="button"
          accessibilityLabel="Smaller text"
          style={[styles.sizeBtn, { borderColor: theme.fg + '44', opacity: i === 0 ? 0.4 : 1 }]}
        >
          <Text style={[styles.sizeSmall, { color: theme.fg }]}>A</Text>
        </Pressable>
        <Text style={[styles.sizeValue, { color: theme.muted }]}>{prefs.fontSize}</Text>
        <Pressable
          onPress={() => i < FONT_SIZES.length - 1 && onChange({ fontSize: FONT_SIZES[i + 1] })}
          disabled={i === FONT_SIZES.length - 1}
          accessibilityRole="button"
          accessibilityLabel="Larger text"
          style={[styles.sizeBtn, { borderColor: theme.fg + '44', opacity: i === FONT_SIZES.length - 1 ? 0.4 : 1 }]}
        >
          <Text style={[styles.sizeLarge, { color: theme.fg }]}>A</Text>
        </Pressable>
      </View>
      <View style={styles.optRow}>
        {(Object.keys(READER_FONTS) as ReaderFontKey[]).map((k) => {
          const on = prefs.font === k;
          return (
            <Pressable
              key={k}
              onPress={() => onChange({ font: k })}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${READER_FONTS[k].label} font`}
              style={[styles.fontChip, { borderColor: on ? theme.link : theme.fg + '44', borderWidth: on ? 2 : 1 }]}
            >
              <Text style={[styles.fontChipText, { color: on ? theme.link : theme.fg, fontFamily: k === 'sans' ? FONTS.uiSemiBold : FONTS.serifMedium }]}>
                {READER_FONTS[k].label}
              </Text>
            </Pressable>
          );
        })}
      </View>
        </>
      )}
      {/* Undo for "Always track": back to being asked each time. */}
      <Pressable
        onPress={() => onChange({ autoTrack: !prefs.autoTrack })}
        accessibilityRole="switch"
        accessibilityState={{ checked: prefs.autoTrack }}
        accessibilityLabel="Always track reads in the reader"
        style={styles.autoRow}
      >
        <Ionicons name={prefs.autoTrack ? 'checkbox' : 'square-outline'} size={20} color={prefs.autoTrack ? theme.link : theme.muted} />
        <Text style={[styles.autoText, { color: theme.fg }]}>Always track reads here</Text>
      </Pressable>
      <Pressable onPress={onGuide} accessibilityRole="button" style={styles.autoRow}>
        <Ionicons name="help-circle-outline" size={20} color={theme.muted} />
        <Text style={[styles.autoText, { color: theme.fg }]}>How the reader works</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1 },
  loading: { fontFamily: FONTS.mono, fontSize: 13, letterSpacing: 1 },

  footer: { position: 'absolute', left: 24, right: 24, flexDirection: 'row', alignItems: 'center', gap: 8 },
  footText: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.4, fontVariant: ['tabular-nums'] },
  trackDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: PALETTE.accent },

  ask: {
    position: 'absolute', left: 16, right: 16,
    borderRadius: RADIUS.lg, borderWidth: 1, padding: 16, gap: 8,
    boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
  },
  askTitle: { fontFamily: FONTS.serifBold, fontSize: 19 },
  askBody: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 19 },
  askRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  askBtn: { flex: 1, height: 46, borderRadius: RADIUS.md, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  askPrimary: { backgroundColor: PALETTE.accent, borderColor: PALETTE.ink, borderWidth: 2 },
  askBtnText: { fontFamily: FONTS.uiBold, fontSize: 15 },
  askAlways: { alignSelf: 'center', paddingVertical: 4 },
  askAlwaysText: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },

  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, fontFamily: FONTS.serifBold, fontSize: 17 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  bottomBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingTop: 12, paddingHorizontal: 14, gap: 14, borderTopWidth: StyleSheet.hairlineWidth,
  },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  progressCol: { flex: 1, gap: 6 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%' },
  progressText: { fontFamily: FONTS.mono, fontSize: 11, textAlign: 'center', fontVariant: ['tabular-nums'] },

  typePanel: { gap: 12 },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  themeChip: { flex: 1, height: 44, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  themeChipText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  sizeBtn: { flex: 1, height: 44, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  sizeSmall: { fontFamily: FONTS.serifMedium, fontSize: 15 },
  sizeLarge: { fontFamily: FONTS.serifMedium, fontSize: 24 },
  sizeValue: { width: 36, textAlign: 'center', fontFamily: FONTS.mono, fontSize: 13, fontVariant: ['tabular-nums'] },
  fontChip: { flex: 1, height: 44, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  fontChipText: { fontSize: 15 },
  autoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  autoText: { fontFamily: FONTS.uiMedium, fontSize: 14 },

  savingScrim: { backgroundColor: 'rgba(17,19,24,0.35)' },
  savingCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingVertical: 16, borderRadius: RADIUS.lg },
  savingText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },

  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17,19,24,0.4)' },
  tocSheet: { maxHeight: '75%', borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingTop: 18 },
  tabs: { flexDirection: 'row', paddingHorizontal: 14, marginBottom: 6, gap: 4 },
  tab: { paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: 2.5, minHeight: 44, justifyContent: 'center' },
  tabText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  tocRow: { minHeight: 48, justifyContent: 'center', paddingRight: 20, paddingVertical: 8 },
  tocLabel: { fontFamily: FONTS.uiMedium, fontSize: 15, lineHeight: 20 },
  removeRow: { paddingHorizontal: 20, paddingVertical: 18 },
  removeText: { fontFamily: FONTS.uiMedium, fontSize: 13 },

  failTitle: { fontFamily: FONTS.serifBold, fontSize: 22, textAlign: 'center', marginTop: 14, paddingHorizontal: 28 },
  failBody: { fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 8, paddingHorizontal: 32, maxWidth: 420 },
  failActions: { flexDirection: 'row', gap: 12, marginTop: 22 },
  readerBtn: { height: 48, paddingHorizontal: 22, borderRadius: RADIUS.lg, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  readerBtnText: { fontFamily: FONTS.uiBold, fontSize: 15 },
});
