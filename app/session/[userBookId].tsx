import type { ScrollViewInstance } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { ANIMATION, FONTS, PALETTE, INK, BORDER_WIDTH, BORDER_WIDTH_THICK, NO_FONT_PAD, RADIUS } from '@/theme/tokens';
import { CENTER_COLUMN } from '@/theme/layout';
import { useApi } from '@/services/ApiContext';
import { UserBook } from '@/services/types';
import { useSessionStore } from '@/stores/sessionStore';
import { track } from '@/lib/analytics';
import { startReadingActivity, updateReadingActivity, endReadingActivity } from '@/lib/liveActivity';
import { loadActiveSession, saveActiveSession, clearActiveSession } from '@/lib/activeSession';
import { PressBlock } from '@/components/shared/PressBlock';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { ErrorState } from '@/components/shared/ErrorState';
import { SessionTimer } from '@/components/session/SessionTimer';
import { SessionControlBar } from '@/components/session/SessionControlBar';
import { ReadingCarousel } from '@/components/session/ReadingCarousel';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { KeyboardLift } from '@/components/shared/KeyboardLift';
import { DURATION, EASE } from '@/theme/motion';

const FOCUS_DURATIONS = [10, 15, 25, 45, 60]; // minutes the reader can commit to in focus mode
const DEFAULT_FOCUS_MIN = 15;
const REVEAL_MS = 4000;
// A persisted session older than this is treated as abandoned (e.g. started, then
// the app was killed and not reopened for half a day) and is discarded on launch
// rather than resurrected — otherwise it would count all that time as reading.
const MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000;

type Phase = 'ready' | 'running';

export default function SessionTracker() {
  const { userBookId } = useLocalSearchParams<{ userBookId: string }>();
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();

  const startSession = useSessionStore((s) => s.startSession);
  const endSession = useSessionStore((s) => s.endSession);

  // Currently-reading shelf for the picker; selection drives which book starts.
  const [readingBooks, setReadingBooks] = useState<UserBook[] | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [initialIndex, setInitialIndex] = useState(0);
  const didCenter = useRef(false);
  const prevLenRef = useRef(0);

  // The book the session actually runs with — frozen at start so the running
  // phase is immune to any later selection/refetch.
  const [sessionBook, setSessionBook] = useState<UserBook | null>(null);

  const [phase, setPhase] = useState<Phase>('ready');
  const [restoring, setRestoring] = useState(true); // checking for a killed-session snapshot
  // The shelf fetch used to have no failure path: one rejected request (offline,
  // a dropped auth token) left readingBooks null forever and the loading guard
  // below rendered a spinner with no close button — on a ROOT stack route above
  // the tabs, so the only way out was the OS back gesture. Offline is a supported
  // state here (sessions queue), so it has to fail visibly and recoverably.
  const [loadError, setLoadError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const readyScrollRef = useRef<ScrollViewInstance>(null);
  const readyViewportH = useRef(0);
  const readyContentH = useRef(0);
  const hintIfClipped = () => {
    if (readyViewportH.current > 0 && readyContentH.current > readyViewportH.current + 1) readyScrollRef.current?.flashScrollIndicators();
  };
  const [focusMinutes, setFocusMinutes] = useState(DEFAULT_FOCUS_MIN); // committed focus length
  const [paused, setPaused] = useState(false);
  // Focus mode's Finish lock. Flipped ONCE when the committed duration is up,
  // instead of a whole-second counter that re-rendered the entire tracker every
  // second just to redraw a countdown (now drawn on the UI thread by the bar).
  const [focusUnlocked, setFocusUnlocked] = useState(false);
  // Correct the starting page (e.g. you read ahead without tracking). null = use
  // the book's stored currentPage. Reset whenever the picker selection changes.
  const [startOverride, setStartOverride] = useState<number | null>(null);
  const [editingStart, setEditingStart] = useState(false);
  const [startInput, setStartInput] = useState('');

  const selectedBook =
    readingBooks && selectedIndex < readingBooks.length ? readingBooks[selectedIndex] : null;

  // Changing the picked book drops any start-page edit (it belonged to the old book).
  useEffect(() => {
    setStartOverride(null);
    setEditingStart(false);
  }, [selectedIndex]);

  // --- clock state (JS refs; wall-clock based so it can never drift or stall) ---
  const startedAtRef = useRef(0);
  const pausedAccumRef = useRef(0); // total ms spent in completed pauses
  const pauseStartRef = useRef<number | null>(null); // ms-epoch the current pause began, or null

  // The only value the UI reads, formatted on the UI thread by SessionTimer via
  // animatedProps. Computed every frame ON the UI thread from mirrors of the
  // clock refs (syncClock), so each second lands on time and never stalls behind
  // a busy JS thread. It used to be written from a 250ms JS setInterval, which
  // put every tick up to 250ms late.
  const elapsedSec = useSharedValue(0);
  const clockStart = useSharedValue(0);
  const clockAccum = useSharedValue(0);
  const clockPause = useSharedValue(-1); // -1 = running
  const syncClock = useCallback(() => {
    clockStart.value = startedAtRef.current;
    clockAccum.value = pausedAccumRef.current;
    clockPause.value = pauseStartRef.current ?? -1;
  }, [clockStart, clockAccum, clockPause]);
  const clock = useFrameCallback(() => {
    const base = clockPause.value >= 0 ? clockPause.value : Date.now();
    elapsedSec.value = Math.max(0, base - clockStart.value - clockAccum.value) / 1000;
  }, false);

  const computeElapsedMs = useCallback(() => {
    const base = pauseStartRef.current ?? Date.now();
    return Math.max(0, base - startedAtRef.current - pausedAccumRef.current);
  }, []);

  // Focus mode = a committed block: the session can't be paused and Finish stays
  // locked until the chosen duration elapses. The whole-second counter runs only
  // as long as that lock needs it — in a normal session it's 0, so the interval
  // never starts, which is what we want since nothing reads it there.
  const focusLockSec = focusMode ? focusMinutes * 60 : 0;

  // --- drive the clock while running ---
  useEffect(() => {
    if (phase !== 'running') return;
    syncClock();
    elapsedSec.value = computeElapsedMs() / 1000; // paint immediately
    clock.setActive(true);
    return () => clock.setActive(false);
  }, [phase, computeElapsedMs, elapsedSec, syncClock, clock]);

  // --- focus lock: one timer to the unlock moment, from the wall clock. Focus
  //     mode can't pause, so the remaining time is fixed once running; a timer
  //     delayed by backgrounding is caught by the foreground re-check below. ---
  useEffect(() => {
    if (phase !== 'running' || !focusMode || focusUnlocked) return;
    const left = focusLockSec * 1000 - computeElapsedMs();
    if (left <= 0) {
      setFocusUnlocked(true);
      return;
    }
    const id = setTimeout(() => setFocusUnlocked(true), left);
    return () => clearTimeout(id);
  }, [phase, focusMode, focusUnlocked, focusLockSec, computeElapsedMs]);

  // --- restore a session that survived a background process-kill ---------------
  // The running session lives in memory, so if the OS reclaims the app while it's
  // backgrounded (a camera in the foreground is a common, memory-heavy trigger),
  // it would be lost on relaunch and the timer would appear to reset. We rehydrate
  // the last snapshot and recompute elapsed from the wall clock, so no time is lost.
  useEffect(() => {
    let alive = true;
    (async () => {
      const snap = await loadActiveSession();
      if (!alive) return;
      if (snap && Date.now() - snap.startedAtMs < MAX_SESSION_AGE_MS) {
        startedAtRef.current = snap.startedAtMs;
        pausedAccumRef.current = snap.pausedAccumMs;
        pauseStartRef.current = snap.pauseStartMs;
        syncClock();
        const ms = computeElapsedMs();
        elapsedSec.value = ms / 1000;
        const snapMinutes = snap.focusMinutes ?? DEFAULT_FOCUS_MIN;
        // Cap using the SNAPSHOT's own duration — state isn't updated yet in this
        // closure, so `focusLockSec` above would still be the default.
        const snapCap = snap.focusMode ? snapMinutes * 60 : 0;
        setFocusUnlocked(snapCap > 0 && ms >= snapCap * 1000);
        setPaused(snap.paused);
        setFocusMode(snap.focusMode);
        setFocusMinutes(snapMinutes);
        setSessionBook(snap.sessionBook);
        startSession({
          userBookId: snap.sessionBook.id,
          bookId: snap.sessionBook.book.id,
          bookTitle: snap.sessionBook.book.title,
          coverUrl: snap.sessionBook.book.coverUrl,
          format: snap.sessionBook.format,
          startedAtMs: snap.startedAtMs,
          startPage: snap.sessionBook.currentPage,
          pageCount: snap.sessionBook.pageCountOverride ?? snap.sessionBook.book.pageCount,
          author: snap.sessionBook.book.authors.join(', ') || null,
        });
        startReadingActivity({
          bookTitle: snap.sessionBook.book.title,
          coverUrl: snap.sessionBook.book.coverUrl,
          format: snap.sessionBook.format,
          startedAtMs: snap.startedAtMs,
          startPage: snap.sessionBook.currentPage,
          pageCount: snap.sessionBook.pageCountOverride ?? snap.sessionBook.book.pageCount,
        });
        setPhase('running');
      } else if (snap) {
        clearActiveSession(); // stale / abandoned — don't resurrect it
      }
      setRestoring(false);
    })();
    return () => {
      alive = false;
    };
    // Run once on mount; all referenced values are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- snap the clock the instant we return to the foreground ------------------
  // The interval self-corrects on its next tick, but recomputing on resume makes
  // the displayed time right immediately (no stale/frozen frame) and re-syncs the
  // focus-lock / cancel windows.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && phase === 'running') {
        const ms = computeElapsedMs();
        elapsedSec.value = ms / 1000;
        if (focusLockSec > 0 && ms >= focusLockSec * 1000) setFocusUnlocked(true);
      }
    });
    return () => sub.remove();
  }, [phase, computeElapsedMs, elapsedSec, focusLockSec]);

  // --- load the currently-reading shelf (does NOT start the session) ---
  // Refetches on focus so a book added via the "add to current reads" flow shows
  // up on return. Skipped while running so an in-flight session is never touched.
  useFocusEffect(
    useCallback(() => {
      if (phase === 'running') return;
      let alive = true;
      (async () => {
        let list: UserBook[];
        try {
          const reading = await api.getUserBooks('reading');
          list = reading;
          if (!reading.some((b) => b.id === userBookId)) {
            const pb = await api.getUserBook(userBookId);
            if (pb && !reading.some((b) => b.id === pb.id)) list = [pb, ...reading];
          }
        } catch {
          if (alive) setLoadError(true);
          return;
        }
        if (!alive) return;
        setLoadError(false);
        setReadingBooks(list);
        if (!didCenter.current) {
          const idx = Math.max(0, list.findIndex((b) => b.id === userBookId));
          setSelectedIndex(idx);
          setInitialIndex(idx);
          didCenter.current = true;
        } else if (list.length > prevLenRef.current) {
          // A book was just added to current reads (newest is unshifted to the
          // front) — focus it so the user can start straight away.
          setSelectedIndex(0);
          setInitialIndex(0);
        } else {
          setSelectedIndex((prev) => Math.min(prev, Math.max(0, list.length - 1)));
        }
        prevLenRef.current = list.length;
      })();
      return () => {
        alive = false;
      };
    }, [api, userBookId, phase, reloadNonce])
  );

  // --- reveal-on-tap (invisible UI) ---
  const detailsOpacity = useSharedValue(1);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const revealDetails = useCallback(() => {
    detailsOpacity.value = withTiming(1, { duration: DURATION.quick });
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      detailsOpacity.value = withTiming(0, { duration: DURATION.base });
    }, REVEAL_MS);
  }, [detailsOpacity]);

  // Pausing is a state change the reader should SEE: show the details (and the
  // PAUSED label in them) and hold them while paused, instead of leaving a frozen
  // clock on an empty screen. Resuming restarts the usual auto-hide.
  useEffect(() => {
    if (phase !== 'running') return;
    if (paused) {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      detailsOpacity.value = withTiming(1, { duration: DURATION.quick });
    } else {
      revealDetails();
    }
  }, [paused, phase, detailsOpacity, revealDetails]);

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  // A running session has no close button (Stop is the way out), so Android's
  // back would drop the reader on Home with no sign the clock is still going.
  // Focus-scoped: the tracker stays mounted under review and session-complete,
  // and an always-on handler hijacked their back button.
  const leaving = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (phase !== 'running') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        Alert.alert('Still reading?', 'Your timer is running. Stop it to save this session.', [
          { text: 'Keep reading', style: 'cancel' },
          {
            text: 'Leave, keep timing',
            onPress: () => {
              leaving.current = true; // the lock-screen timer keeps going
              router.back();
            },
          },
        ]);
        return true;
      });
      return () => sub.remove();
    }, [phase, router])
  );

  // Safety net: clear any live activity if the tracker unmounts (idempotent),
  // unless the reader left on purpose with the clock still running.
  useEffect(() => () => { if (!leaving.current) endReadingActivity(); }, []);

  const detailsStyle = useAnimatedStyle(() => ({ opacity: detailsOpacity.value }));

  // Persist a corrected starting page (you read ahead without tracking). Clamped
  // to the book length; saved so it sticks even if you don't start the session.
  const beginEditStart = () => {
    Haptics.selectionAsync();
    setStartInput(String(startOverride ?? selectedBook?.currentPage ?? 0));
    setEditingStart(true);
  };
  const confirmEditStart = () => {
    if (!selectedBook) return;
    const max = selectedBook.book.pageCount ?? null;
    let n = parseInt(startInput, 10);
    if (isNaN(n) || n < 0) n = 0;
    if (max && max > 0) n = Math.min(n, max);
    setStartOverride(n);
    setEditingStart(false);
    api.updateCurrentPage(selectedBook.id, n).catch(() => {}); // best-effort persist
  };

  const beginSession = () => {
    const b = selectedBook;
    if (!b) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const start = startOverride ?? b.currentPage;
    // Freeze the running book at the (possibly corrected) start page so progress
    // and the finish calc both use it.
    setSessionBook({ ...b, currentPage: start });
    startedAtRef.current = Date.now();
    pausedAccumRef.current = 0;
    pauseStartRef.current = null;
    syncClock();
    elapsedSec.value = 0;
    setFocusUnlocked(false);
    startSession({
      userBookId: b.id,
      bookId: b.book.id,
      bookTitle: b.book.title,
      coverUrl: b.book.coverUrl,
      format: b.format,
      startedAtMs: startedAtRef.current,
      startPage: start,
      pageCount: b.pageCountOverride ?? b.book.pageCount,
      author: b.book.authors.join(', ') || null,
    });
    setPhase('running');
    // Persist so the session survives a background process-kill (see restore effect).
    saveActiveSession({
      sessionBook: { ...b, currentPage: start },
      startedAtMs: startedAtRef.current,
      pausedAccumMs: 0,
      pauseStartMs: null,
      paused: false,
      focusMode,
      focusMinutes,
      savedAt: Date.now(),
    });
    // Live activity (lock screen / Dynamic Island) — no-op until the dev build.
    startReadingActivity({
      bookTitle: b.book.title,
      coverUrl: b.book.coverUrl,
      format: b.format,
      startedAtMs: startedAtRef.current,
      startPage: start,
      pageCount: b.pageCountOverride ?? b.book.pageCount,
    });
    revealDetails();
  };

  const togglePause = () => {
    if (focusMode) return; // focus mode is a committed block — no pausing
    let nextPaused: boolean;
    if (paused) {
      if (pauseStartRef.current != null) {
        pausedAccumRef.current += Date.now() - pauseStartRef.current;
        pauseStartRef.current = null;
      }
      syncClock();
      setPaused(false);
      nextPaused = false;
      updateReadingActivity({ paused: false });
    } else {
      pauseStartRef.current = Date.now();
      syncClock();
      setPaused(true);
      nextPaused = true;
      updateReadingActivity({ paused: true });
    }
    // Re-persist the updated pause accounting so a kill restores the right elapsed.
    if (sessionBook) {
      saveActiveSession({
        sessionBook,
        startedAtMs: startedAtRef.current,
        pausedAccumMs: pausedAccumRef.current,
        pauseStartMs: pauseStartRef.current,
        paused: nextPaused,
        focusMode,
        focusMinutes,
        savedAt: Date.now(),
      });
    }
  };

  // Finish hands off to the Review screen rather than submitting. Nothing is
  // recorded here any more, and crucially the recovery snapshot is NOT cleared —
  // it now survives until Review saves, so a crash between the two restores the
  // session instead of losing it. The elapsed time travels as a param because a
  // paused session's elapsed differs from now-minus-startedAt.
  const beginFinish = () => {
    router.push(`/session/review?elapsedMs=${computeElapsedMs()}` as Href);
  };

  // Focus-mode escape hatch: long-pressing the locked Finish button ends the
  // commitment early. It FINISHES (records what you've read) rather than
  // discarding — you did the reading, it counts. Confirmed so it's deliberate.
  const endFocusEarly = () => {
    Alert.alert(
      'End focus early?',
      `You set a ${focusMinutes}-minute focus block. You can finish now and log everything you've read so far.`,
      [
        { text: 'Keep reading', style: 'cancel' },
        { text: 'Finish now', onPress: beginFinish },
      ]
    );
  };

  // Drop a just-started session before it's ever recorded. Finish is the only
  // path that calls completeSession, so cancelling simply leaves the tracker —
  // no session row, no streak/XP touched, nothing to reverse.


  const goAddReading = () => router.push('/(modals)/add-book?status=reading' as Href);

  // Wait until the kill-recovery check is done; a restored running session renders
  // from `sessionBook` and doesn't need the reading-shelf to have loaded.
  if (loadError && !readingBooks && phase !== 'running') {
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <View style={[styles.readyTopBar, { paddingTop: insets.top + 8 }]}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Close without starting"
            style={[styles.closeBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
          >
            <Ionicons name="close" size={22} color={t.text} />
          </Pressable>
        </View>
        <ErrorState
          onRetry={() => {
            setLoadError(false);
            setReloadNonce((n) => n + 1);
          }}
          title="Can't load your shelf"
          message="We couldn't reach your books just now. Check your connection and try again."
        />
      </View>
    );
  }

  if (restoring || (!readingBooks && phase !== 'running')) {
    return (
      <View style={[styles.loading, { backgroundColor: t.bg }]}>
        <LoadingIndicator />
      </View>
    );
  }

  // ── Confirmation screen — pick the book, then start ─────────────────────────
  if (phase === 'ready') {
    // Unreachable (the loading guard above returns when readingBooks is null and
    // we're not running) — this just narrows the type for the ready render.
    if (!readingBooks) return null;
    const isAudio = selectedBook?.format === 'audiobook';
    const Body = reduce ? View : Animated.View;
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <View style={[styles.readyTopBar, { paddingTop: insets.top + 8 }]}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Close without starting"
            style={[styles.closeBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
          >
            <Ionicons name="close" size={22} color={t.text} />
          </Pressable>
        </View>

        {/* Scrolls only when it has to. The carousel is a fixed 258dp and the title
            can wrap to two lines, so on a short viewport — an Android phone with a
            nav bar has ~48dp less than the equivalent iPhone — the centred block
            outgrew its flex space and spilled into the footer, which is why the
            start-page chip sat flush against the Focus mode card. flexGrow + centre
            keeps it exactly as designed when there's room. */}
        {/* When it does overflow, the start-page chip is the part below the fold and
            nothing said so — flash the indicator once so the reader knows to scroll. */}
        <ScrollView
          ref={readyScrollRef}
          style={styles.readyScroll}
          contentContainerStyle={styles.readyScrollContent}
          onLayout={(e) => { readyViewportH.current = e.nativeEvent.layout.height; hintIfClipped(); }}
          onContentSizeChange={(_, h) => { readyContentH.current = h; hintIfClipped(); }}
        >
        <Body {...(reduce ? {} : { entering: FadeIn.duration(ANIMATION.durationNormal).easing(EASE.out) })} style={styles.readyBody}>
          <Text style={[styles.pickLabel, { color: t.textSec }]}>
            {readingBooks.length > 1 ? 'WHAT ARE YOU READING?' : 'TONIGHT’S READ'}
          </Text>

          <ReadingCarousel
            books={readingBooks}
            initialIndex={initialIndex}
            onSelect={setSelectedIndex}
            onAddPress={goAddReading}
          />

          <View style={styles.readyText}>
            {selectedBook ? (
              <>
                <Text style={[styles.readyTitle, { color: t.text }]} numberOfLines={2}>
                  {selectedBook.book.title}
                </Text>
                <Text style={[styles.readyAuthor, { color: t.textSec }]} numberOfLines={1}>
                  {selectedBook.book.authors.join(', ')}
                </Text>
                {isAudio ? (
                  <Text style={[styles.readyStartPage, { color: t.textTer }]}>Picking up where you left off</Text>
                ) : (
                  <Pressable
                    onPress={beginEditStart}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Starting on page ${startOverride ?? selectedBook.currentPage}. Tap to change if you read ahead.`}
                    style={[styles.startPageChip, { borderColor: t.border, backgroundColor: t.bgSec }]}
                  >
                    <Text style={[styles.readyStartPage, { color: t.textSec }]}>
                      Starting on page{' '}
                      <Text style={{ color: t.accentText, fontFamily: FONTS.uiBold }}>
                        {startOverride ?? selectedBook.currentPage}
                      </Text>
                    </Text>
                    <Ionicons name="pencil" size={13} color={t.accentText} />
                  </Pressable>
                )}
              </>
            ) : (
              <>
                <Text style={[styles.readyTitle, { color: t.text }]}>Add a book</Text>
                <Text style={[styles.readyAuthor, { color: t.textSec }]}>
                  Put a book on your current reads to track a session.
                </Text>
              </>
            )}
          </View>
        </Body>
        </ScrollView>

        <View style={[styles.readyFooter, { paddingBottom: insets.bottom + 20 }]}>
          {selectedBook ? (
            <>
              <View style={styles.focusWrap}>
                <Pressable
                  onPress={() => setFocusMode((v) => !v)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: focusMode }}
                  accessibilityLabel="Focus mode"
                  style={[styles.focusRow, { backgroundColor: t.bgSec, borderColor: focusMode ? t.accent : t.border }]}
                >
                  <View style={[styles.focusIcon, { backgroundColor: t.accentMuted }]}>
                    <Ionicons name="lock-closed" size={16} color={t.accentText} />
                  </View>
                  <View style={styles.focusTextWrap}>
                    <Text style={[styles.focusTitle, { color: t.text }]}>Focus mode</Text>
                    <Text style={[styles.focusSub, { color: t.textSec }]}>
                      {focusMode
                        ? `No pausing — Finish unlocks after ${focusMinutes} min.`
                        : 'Commit to a set time — no pausing, no bailing early.'}
                    </Text>
                  </View>
                  <Switch
                    value={focusMode}
                    onValueChange={setFocusMode}
                    trackColor={{ false: t.bgTer, true: t.accent }}
                    // Theme-aware, matching Settings. PALETTE.text is the DARK theme's cream:
                    // in light mode it put a cream knob on the cream off-track (~1.1:1),
                    // invisible on Android, where the thumb has no shadow.
                    thumbColor={t.text}
                    ios_backgroundColor={t.bgTer}
                  />
                </Pressable>

                {focusMode ? (
                  <View style={styles.durationRow}>
                    {FOCUS_DURATIONS.map((min) => {
                      const active = min === focusMinutes;
                      return (
                        <Pressable
                          key={min}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setFocusMinutes(min);
                          }}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`Focus for ${min} minutes`}
                          style={[
                            styles.durationChip,
                            { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentMuted : 'transparent' },
                          ]}
                        >
                          <Text style={[styles.durationText, { color: active ? t.accentText : t.textSec }]}>{min}m</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              <ConfirmButton label="Start reading" icon="play" onPress={beginSession} />
              <Text style={[styles.readyHint, { color: t.textTer }]}>The timer starts the moment you tap.</Text>
            </>
          ) : (
            <ConfirmButton label="Add a book" icon="add" onPress={goAddReading} />
          )}
        </View>

        {/* Starting-page dialog — a keyboard-aware bottom sheet so the input is
            never hidden behind the keyboard and the prompt can't be missed. */}
        {editingStart && selectedBook ? (
          <KeyboardLift style={styles.entryOverlay}>
            <Pressable style={styles.entryBackdrop} onPress={() => setEditingStart(false)} accessibilityRole="button" accessibilityLabel="Dismiss" />
            <View style={[styles.entrySheet, { backgroundColor: t.bgSec, paddingBottom: insets.bottom + 20 }]}>
              <Text style={[styles.entryTitle, { color: t.text }]}>What page are you starting on?</Text>
              <Text style={[styles.entryHint, { color: t.textSec }]}>
                We have you on page {selectedBook.currentPage}. Bump it up if you read ahead without tracking.
              </Text>
              <TextInput
                value={startInput}
                onChangeText={setStartInput}
                keyboardType="number-pad"
                returnKeyType="done"
                autoFocus
                selectTextOnFocus
                maxLength={5}
                onSubmitEditing={confirmEditStart}
                style={[styles.entryInput, { color: t.text, borderColor: t.accent }]}
                accessibilityLabel="Starting page"
              />
              <PressBlock
                onPress={confirmEditStart}
                accessibilityLabel="Set starting page"
                style={[styles.entryBtn, { backgroundColor: t.accent, borderColor: INK }]}
              >
                <Text style={styles.entryBtnText}>Set page</Text>
              </PressBlock>
            </View>
          </KeyboardLift>
        ) : null}
      </View>
    );
  }

  // ── Running tracker (invisible UI) ──────────────────────────────────────────
  const book = sessionBook;
  if (!book) {
    return (
      <View style={[styles.loading, { backgroundColor: t.bg }]}>
        <LoadingIndicator />
      </View>
    );
  }
  const isAudio = book.format === 'audiobook';
  // Focus mode: Finish unlocks only after the committed duration (no pausing, so no
  // pause guard needed). Non-focus: the control bar surfaces Finish only in the
  // paused state (Strava-style), so it's always finishable — canStop is focus-only.
  const canStop = focusMode ? focusUnlocked : true;

  return (
    <Animated.View
      style={[styles.root, { backgroundColor: t.bg }]}
      entering={reduce ? undefined : FadeIn.duration(ANIMATION.durationNormal).easing(EASE.out)}
    >
      {/* Tap surface toggles detail reveal */}
      <Pressable style={styles.tapSurface} onPress={revealDetails} accessibilityRole="none">
        <View style={styles.center}>
          {/* Revealed context */}
          <Animated.View style={[styles.details, detailsStyle]}>
            <Text style={[styles.bookTitle, { color: t.text }]} numberOfLines={1}>
              {book.book.title}
            </Text>
            <Text style={[styles.readingLabel, { color: t.accentText }]}>
              {paused ? 'Paused' : isAudio ? 'Listening' : 'Reading'}
            </Text>
          </Animated.View>

          {/* The clock */}
          <SessionTimer elapsedSec={elapsedSec} style={{ color: t.text }} />

          {/* Page progress (revealed) */}
          {!isAudio ? (
            <Animated.View style={[styles.progressWrap, detailsStyle]}>
              <ProgressBar
                value={book.currentPage}
                max={book.book.pageCount ?? 1}
                height={6}
                animateOnMount={false}
              />
              <Text style={[styles.startedOn, { color: t.textTer }]}>
                Started on page {book.currentPage}
              </Text>
            </Animated.View>
          ) : null}
        </View>
      </Pressable>

      {/* Controls */}
      <View style={[styles.controls, { paddingBottom: insets.bottom + 16 }]}>
        <SessionControlBar
          isPaused={paused}
          canStop={canStop}
          elapsedSec={elapsedSec}
          lockSec={focusMode ? focusLockSec : 0}
          showPause={!focusMode}
          onEndEarly={endFocusEarly}
          onTogglePause={togglePause}
          onStop={beginFinish}
        />
      </View>

    </Animated.View>
  );
}

function ConfirmButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  return (
    <View style={styles.startBtnWrap}>
      <PressBlock onPress={onPress} accessibilityLabel={label} style={styles.startBtn}>
        <Ionicons name={icon} size={22} color={PALETTE.onAccent} />
        <Text style={styles.startBtnText}>{label.toUpperCase()}</Text>
      </PressBlock>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Ready screen
  readyTopBar: { ...CENTER_COLUMN, paddingHorizontal: 20 },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyScroll: { flex: 1 },
  // flexGrow so a short screen scrolls instead of overlapping; justifyContent so a
  // tall one still centres. paddingBottom is the minimum air above the footer.
  readyScrollContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 18 },
  readyBody: { alignItems: 'center', justifyContent: 'center', gap: 22 },
  pickLabel: { fontFamily: FONTS.uiBold, fontSize: 12, letterSpacing: 1.6 },
  readyText: { ...CENTER_COLUMN, alignItems: 'center', gap: 6, paddingHorizontal: 32, minHeight: 92 },
  readyTitle: { fontFamily: FONTS.displayBold, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  readyAuthor: { fontFamily: FONTS.uiRegular, fontSize: 15, textAlign: 'center' },
  readyStartPage: { fontFamily: FONTS.uiMedium, fontSize: 13, fontVariant: ['tabular-nums'] },
  startPageChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH,
  },
  readyFooter: { ...CENTER_COLUMN, paddingHorizontal: 24, gap: 14, alignItems: 'center' },
  focusWrap: { width: '100%', gap: 10 },
  focusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    padding: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  focusIcon: { width: 32, height: 32, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  focusTextWrap: { flex: 1, gap: 2 },
  focusTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  focusSub: { fontFamily: FONTS.uiRegular, fontSize: 12, lineHeight: 16 },
  durationRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  durationChip: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationText: { fontFamily: FONTS.uiBold, fontSize: 14, fontVariant: ['tabular-nums'], ...NO_FONT_PAD },
  startBtnWrap: { width: '100%', position: 'relative' },
  startGlow: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 10,
    bottom: -6,
    borderRadius: RADIUS.md,
    opacity: 0,
    backgroundColor: PALETTE.accent,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 58,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH_THICK,
    borderColor: INK,
    backgroundColor: PALETTE.accent,
  },
  startBtnText: { fontFamily: FONTS.uiBold, fontSize: 16, letterSpacing: 1, color: PALETTE.onAccent },
  readyHint: { fontFamily: FONTS.uiRegular, fontSize: 12.5 },

  // Running tracker
  tapSurface: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: 32 },
  details: { alignItems: 'center', gap: 6 },
  bookTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 16, maxWidth: 280, textAlign: 'center' },
  readingLabel: { fontFamily: FONTS.uiBold, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase' },
  progressWrap: { width: 220, gap: 8, alignItems: 'center' },
  startedOn: { fontFamily: FONTS.uiMedium, fontSize: 12 },
  controls: { ...CENTER_COLUMN, paddingHorizontal: 20 },

  // End-page entry
  entryOverlay: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  entryBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: PALETTE.overlay },
  entrySheet: { ...CENTER_COLUMN, borderTopLeftRadius: 0, borderTopRightRadius: 0, padding: 24, gap: 12 },
  entryTitle: { fontFamily: FONTS.uiBold, fontSize: 20 },
  entryHint: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  entryInput: {
    fontFamily: FONTS.uiBold,
    fontSize: 40,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    borderBottomWidth: 2,
    paddingVertical: 8,
    marginVertical: 8,
  },
  entryBtn: { minHeight: 52, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, alignItems: 'center', justifyContent: 'center' },
  btnBusy: { opacity: 0.7 },
  entryBtnText: { fontFamily: FONTS.uiSemiBold, fontSize: 16, color: PALETTE.onAccent },
});
