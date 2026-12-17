import type { HostInstance, ScrollViewInstance } from 'react-native';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { CENTER_COLUMN_FILL } from '@/theme/layout';
import { DURATION, EASE } from '@/theme/motion';
import { CardTextColor } from '@/services/cardColors';
import { CardColorPicker, PreviewChecker } from '@/components/shared/CardColorPicker';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, NO_FONT_PAD, RADIUS, BORDER_WIDTH } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { useSessionStore } from '@/stores/sessionStore';
import { ShareCardCanvas, CardStats } from '@/components/shared/ShareCardCanvas';
import { BookArt, CardLayout, buildWeek, fmtMinutes, layoutsFor, readName, shortDate, type WeekDay } from '@/lib/shareCard';
import { isStreakTier } from '@/lib/streakCelebration';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';
import { FirstTimeTip } from '@/components/tour/FirstTimeTip';

type SaveStatus = 'idle' | 'working' | 'saved' | 'denied' | 'error';

const CAPTURE_WIDTH = 1080; // off-screen render width → crisp 1080×1350 export
const CARD_RATIO = 1.25;    // 4:5 — keep in sync with ShareCardCanvas

// Share composer (blueprint Section 10/15). Every card is a transparent PNG, a
// sticker for the reader's own story the way Strava's stat overlays are. The
// carousel only offers layouts the data can fill (lib/shareCard layoutsFor), and a
// personal best or streak milestone goes first.
// "Save to Photos" rasterises an off-screen 1080×1350 copy via react-native-view-shot
// and writes it to the library with expo-media-library (both require a dev build —
// not available in Expo Go).
export default function ShareCard() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ w: 0, h: 0 });

  const result = useSessionStore((s) => s.lastResult);
  const active = useSessionStore((s) => s.active);
  // Re-share mode: opened from a past session's detail with its stats as params.
  const params = useLocalSearchParams<{
    title?: string; cover?: string; format?: string; pages?: string; minutes?: string; pph?: string;
    streak?: string; pagesTotal?: string; booksTotal?: string;
    // Book-report mode, opened from a finished book's reading report. Leads with
    // the days it took rather than a single session.
    report?: string; days?: string; sessionCount?: string; pace?: string; bookPages?: string;
    // Re-share extras from session history: where the read sat in the book, who
    // wrote it, when it ended, and whether it was a personal best.
    author?: string; startPage?: string; endPage?: string; pageCount?: string; endedAt?: string; pb?: string;
    // Quote mode, opened from a highlight in the in-app reader.
    quote?: string;
  }>();
  const isReport = params.report === '1';
  const isQuote = !!params.quote;
  const reshare = params.pages !== undefined;
  // Streak mode: opened from the streak celebration, so the card leads with the
  // streak instead of a session. There's no book behind it — the canvas already
  // falls back to the progress mark when there's no title.
  const streakDays = params.streak ? Number(params.streak) : null;
  const [levelName, setLevelName] = useState('Reader');
  const [layout, setLayout] = useState<CardLayout | null>(null);
  const [bookArt, setBookArt] = useState<BookArt | null>(null);
  const [textColor, setTextColor] = useState<CardTextColor>('white');
  const [week, setWeek] = useState<WeekDay[] | null>(null);
  // The moment the card describes: a live session just ended, so "now".
  const [now] = useState(() => new Date());
  const [status, setStatus] = useState<SaveStatus>('idle');

  // Off-screen, full-resolution target that the capture reads from.
  const shotRef = useRef<HostInstance>(null);
  const styleScrollRef = useRef<ScrollViewInstance>(null);
  const [perm, requestPerm] = MediaLibrary.usePermissions({ writeOnly: true, granularPermissions: ['photo'] });

  useEffect(() => {
    let alive = true;
    api.getProfile().then((p) => alive && setLevelName(p.levelName)).catch(() => {});
    // This week's minutes, for the week bars and the streak card's dots. Only for
    // a session just read or a streak share: a re-share is about another week.
    if (!reshare && !isReport && !isQuote) {
      api.getStats()
        .then((st) => alive && setWeek(buildWeek(st.heatmapDays, new Date())))
        .catch((e) => console.warn('[share-card] week stats failed', e));
    }
    return () => { alive = false; };
  }, [api, reshare, isReport, isQuote]);

  // reset transient feedback when the user changes the design
  useEffect(() => {
    setStatus('idle');
  }, [layout, textColor, bookArt]);

  // Report mode carries everything it needs in params, so it must be listed
  // here too — without it the screen fell through to "Nothing to share yet"
  // and the Share this read button looked broken.
  if (!result && !reshare && streakDays == null && !isReport && !isQuote) {
    return (
      <View style={[styles.fallback, { backgroundColor: t.bg }]}>
        <Text style={[styles.fallbackText, { color: t.textSec }]}>Nothing to share yet.</Text>
        <Pressable
          onPress={() => router.dismissTo('/(tabs)/home' as Href)}
          hitSlop={12}
          accessibilityRole="button"
        >
          <Text style={[styles.fallbackLink, { color: t.accentText }]}>Back to Home</Text>
        </Pressable>
      </View>
    );
  }

  // Stats come from the re-share params (a past session) or the last live result.
  const pages = reshare ? Number(params.pages) : (result?.pagesRead ?? 0);
  const minutes = reshare
    ? Number(params.minutes)
    : Math.max(1, Math.round((result?.durationSeconds ?? 60) / 60));
  const pph = reshare
    ? Number(params.pph)
    : (result?.pph ?? Math.round((pages / ((result?.durationSeconds ?? 3600) / 3600)) * 10) / 10);
  // Everything but a live session carries its book in params.
  const fromParams = isReport || reshare || isQuote;
  const bookTitle = fromParams ? params.title : active?.bookTitle;
  const bookAuthor = fromParams ? (params.author || null) : (active?.author ?? null);
  const bookCoverUrl = fromParams ? (params.cover || null) : (active?.coverUrl ?? null);
  const bookFormat = (fromParams ? params.format : active?.format) as CardStats['format'];
  const isAudio = bookFormat === 'audiobook';

  // Where the read sat in the book: drives the page route, the progress ring and
  // the shape of the book mark. A live paged session knows it; a re-share carries
  // it from history. Report mode takes none of `active`, which is whatever session
  // is live right now — a DIFFERENT book.
  const numOrNull = (v?: string) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const bookPageCount = isReport || isAudio ? null : reshare ? numOrNull(params.pageCount) : (active?.pageCount ?? null);
  const bookStartPage = isReport || isAudio ? null : reshare ? numOrNull(params.startPage) : (active?.startPage ?? null);
  const bookEndPage = bookStartPage == null ? null : reshare ? numOrNull(params.endPage) : bookStartPage + pages;
  const hasRange = !!bookPageCount && bookStartPage != null && bookEndPage != null && bookEndPage > bookStartPage;

  const streak = reshare || isReport ? null : streakDays ?? (result?.streak.current || null);
  const isPersonalBest = reshare ? params.pb === '1' : !!result?.isPersonalBest && !isAudio;
  const streakMilestone = !reshare && !!result?.streak.incremented && isStreakTier(result.streak.current);

  // When it happened: a live read just ended; a re-share carries its end time.
  const endedAt = reshare ? (params.endedAt ? new Date(params.endedAt) : null) : now;
  const validEnd = endedAt && !Number.isNaN(endedAt.getTime()) ? endedAt : null;
  const when = isReport
    ? { readName: null, date: null }
    : streakDays != null
    ? { readName: null, date: shortDate(now) }
    : { readName: validEnd ? readName(validEnd) : null, date: validEnd ? shortDate(validEnd) : null };

  // A live session that ended moments ago may not be in the cached stats yet,
  // so today's bar is at least this session.
  const weekDays = week && !reshare && streakDays == null
    ? week.map((d) => (d.today ? { ...d, minutes: Math.max(d.minutes, minutes) } : d))
    : week;
  const hasWeek = !!weekDays?.some((d) => d.minutes > 0);

  const num = (v?: string) => (v && Number(v) > 0 ? Number(v).toLocaleString() : null);
  const streakSub = [
    num(params.pagesTotal) ? { label: 'pages read', value: num(params.pagesTotal)! } : null,
    num(params.booksTotal) ? { label: 'books', value: num(params.booksTotal)! } : null,
  ].filter(Boolean) as CardStats['sub'];

  // TWO, never three (see CardStats.sub). Time plus pace tells the story of a
  // finished book; an audiobook has no pace, so it shows sessions instead.
  const reportSub = [
    { label: 'minutes', value: params.minutes ?? '0' },
    params.pace
      ? { label: 'pages/hr', value: params.pace }
      : { label: 'sessions', value: params.sessionCount ?? '0' },
  ] as CardStats['sub'];

  const pace = String(Math.round(pph || 0));
  const fourth = streak
    ? { label: 'Streak', value: String(streak), unit: 'd' }
    : hasRange
    ? { label: 'Through', value: String(Math.round((bookEndPage! / bookPageCount!) * 100)), unit: '%' }
    : null;
  const grid: NonNullable<CardStats['grid']> = isReport
    ? [
        { label: 'Days', value: params.days || '—' },
        { label: 'Time', value: fmtMinutes(Number(params.minutes ?? 0)) },
        params.pace ? { label: 'Pace', value: params.pace, unit: ' p/h' } : { label: 'Sessions', value: params.sessionCount ?? '0' },
        ...(num(params.bookPages) ? [{ label: 'Pages', value: num(params.bookPages)! }] : []),
      ]
    : isAudio
    ? [
        { label: 'Listened', value: fmtMinutes(minutes) },
        ...(streak ? [{ label: 'Streak', value: String(streak), unit: 'd' }] : []),
      ]
    : [
        { label: 'Pages', value: String(pages) },
        { label: 'Time', value: fmtMinutes(minutes) },
        { label: 'Pace', value: pace, unit: ' p/h' },
        ...(fourth ? [fourth] : []),
      ];

  const shared = { bookTitle, bookAuthor, bookCoverUrl, format: bookFormat, grid, streak, week: weekDays, ...when };
  const stats: CardStats = isQuote
    ? { ...shared, readName: null, date: null, quote: params.quote, headline: '', headlineUnit: '', sub: [] }
    : isReport
    ? {
        ...shared,
        headline: params.days || '—',
        headlineUnit: params.days === '1' ? 'day to finish' : 'days to finish',
        sub: reportSub,
      }
    : streakDays != null
    ? {
        ...shared,
        bookTitle: undefined,
        bookAuthor: null,
        headline: String(streakDays),
        headlineUnit: streakDays === 1 ? 'day read' : 'day streak',
        sub: streakSub,
      }
    : isAudio
    ? {
        // An audiobook has no pages, so it leads with the minutes. It used to put
        // "0 pages read" on the card.
        ...shared,
        headline: String(minutes),
        headlineUnit: 'minutes listened',
        sub: streak ? [{ label: 'day streak', value: String(streak) }] : [],
      }
    : {
        ...shared,
        headline: String(pages),
        headlineUnit: pages === 1 ? 'page read' : 'pages read',
        sub: [
          { label: 'minutes', value: String(minutes) },
          { label: 'pages/hr', value: pace },
        ],
        pageCount: bookPageCount,
        startPage: bookStartPage,
        endPage: bookEndPage,
      };

  // The style carousel — one page per card style. Swiping the preview left/right
  // picks the style (a 4-up segmented control couldn't fit its labels on Android).
  const LAYOUTS = layoutsFor({
    mode: isQuote ? 'quote' : isReport ? 'report' : streakDays != null ? 'streak' : 'session',
    hasRange,
    streak,
    streakMilestone,
    isPersonalBest,
    hasWeek,
  }).map((key) => ({ key, label: LAYOUT_LABEL[key] }));
  const current = layout && LAYOUTS.some((l) => l.key === layout) ? layout : LAYOUTS[0].key;
  const idx = Math.max(0, LAYOUTS.findIndex((l) => l.key === current));
  const art: BookArt = bookArt ?? (bookCoverUrl ? 'cover' : 'mark');
  const usesArt = (current === 'feature' || current === 'stats' || current === 'quote') && !!stats.bookTitle;

  const onStyleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!area.w) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / area.w);
    const next = LAYOUTS[Math.max(0, Math.min(LAYOUTS.length - 1, i))];
    if (next && next.key !== current) {
      Haptics.selectionAsync();
      setLayout(next.key);
    }
  };

  const goToStyle = (i: number) => {
    if (!area.w) return;
    styleScrollRef.current?.scrollTo({ x: i * area.w, animated: true });
  };

  // Size the card to fit the measured preview area by BOTH width and height, so it
  // can never overflow into the controls above/below it. A plain function, not a
  // hook: this runs after the "Nothing to share" early return.
  const previewW = (() => {
    if (!area.w || !area.h) return 0;
    const byWidth = area.w - 28;
    // area.h includes the preview area's own padding (12 + 12) and the card sits
    // in a box with 10 each side: 28 alone sized it 16px too tall, and the
    // overflow cut the card's top and bottom edges off.
    const byHeight = (area.h - 24 - 20 - 4) / CARD_RATIO;
    return Math.max(120, Math.min(byWidth, byHeight, 300));
  })();

  const onPreviewLayout = (e: LayoutChangeEvent) =>
    setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const capture = () =>
    captureRef(shotRef, {
      format: 'png', // PNG preserves the alpha channel for overlay mode
      quality: 1,
      result: 'tmpfile',
    });

  const saveToPhotos = async () => {
    if (status === 'working') return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('working');
    // Two different native calls behind one message. Naming the step is the
    // difference between "it failed" and knowing WHICH half failed.
    let step: 'render' | 'save' = 'render';
    try {
      const granted = perm?.granted ? perm : await requestPerm();
      if (!granted.granted) {
        setStatus('denied');
        return;
      }
      const uri = await capture();
      step = 'save';
      // SDK 57: `saveToLibraryAsync` imported from the package root is a stub that
      // THROWS at runtime (expo-media-library/src/legacyWarnings.ts) — it still
      // type-checks, so nothing caught this until a save failed on device.
      // `Asset.create` is the class-based replacement.
      await MediaLibrary.Asset.create(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatus('saved');
    } catch (err) {
      // A bare `catch {}` here is what made the SDK 57 breakage undiagnosable:
      // capture failure, a throwing deprecation stub and a full disk all showed
      // the reader the same sentence and left nothing in the logs.
      console.warn(`[share-card] ${step} failed:`, err);
      setStatus('error');
    }
  };

  const shareText = isQuote
    ? `“${params.quote}”\n— ${[bookTitle, bookAuthor].filter(Boolean).join(', ')}\n\nRead on Quire.`
    : `${pages} pages in ${minutes} min · ${levelName} on Quire.\nTrack every page you read.`;

  const onShare = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const uri = await capture();
      if (Platform.OS === 'ios') {
        await Share.share({ url: uri, message: `${levelName} on Quire. Track every page you read.` });
      } else {
        // RN's Share drops `url` on Android, so the card went out as text only.
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your card' });
      }
    } catch (err) {
      console.warn('[share-card] share failed, sending text', err);
      try {
        await Share.share({ message: shareText });
      } catch (e) {
        console.warn('[share-card] text share failed', e);
      }
    }
  };

  const statusLine: Record<SaveStatus, string> = {
    idle: 'Saves a transparent PNG you can drop over your story.',
    working: 'Saving…',
    saved: 'Saved to Photos.',
    denied: 'Photo access is off. Enable it in Settings to save.',
    error: 'Could not save. Try again.',
  };

  return (
    <View style={[styles.root, { backgroundColor: t.bg, paddingTop: insets.top + 8 }]}>
      {/* Quote cards have one layout: nothing to swipe, so no tip. */}
      {LAYOUTS.length > 1 ? <FirstTimeTip id="share-card" /> : null}
      {/* Paper bleeds to the edges; the composer is clamped to the centred reading
          column so the preview never balloons on a tablet. */}
      <View style={styles.column}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Share your reading</Text>
        <HeaderIconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      {/* Preview — a swipeable carousel, one page per style. */}
      <View style={styles.previewArea} onLayout={onPreviewLayout}>
        {previewW > 0 && area.w > 0 ? (
          <ScrollView
            ref={styleScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onStyleScrollEnd}
            style={styles.carousel}
            contentContainerStyle={styles.carouselContent}
          >
            {LAYOUTS.map((l) => (
              <View key={l.key} style={[styles.page, { width: area.w }]}>
                <View style={[styles.previewBox, { width: previewW + 20 }]}>
                  <PreviewChecker textColor={textColor} />
                  <View style={styles.cardWrap}>
                    <ShareCardCanvas
                      layout={l.key}
                      stats={stats}
                      levelName={levelName}
                      textColor={textColor}
                      bookArt={art}
                      width={previewW}
                    />
                  </View>
                </View>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>

      {/* Style indicator — name + dots (tap a dot to jump) */}
      <View style={styles.controls}>
        {/* The book picture is a small button on the name line, not a row of its
            own: a row that comes and goes either moves the preview or leaves a
            hole on the cards that don't use it. Here it fades without moving
            anything. */}
        <View style={styles.nameLine}>
          <Text style={[styles.styleName, { color: t.text }]}>{LAYOUTS[idx]?.label}</Text>
          {stats.bookTitle ? (
            <FadeRow visible={usesArt} style={styles.artPillWrap}>
              <BookArtButton value={art} onChange={setBookArt} hasCover={!!bookCoverUrl} />
            </FadeRow>
          ) : null}
        </View>
        <View style={styles.dots}>
          {LAYOUTS.map((l, i) => (
            <Pressable
              key={l.key}
              onPress={() => goToStyle(i)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`${l.label} style`}
              accessibilityState={{ selected: i === idx }}
            >
              <View
                style={[
                  styles.dot,
                  i === idx
                    ? { backgroundColor: t.accent, width: 22 }
                    : { backgroundColor: t.textTer, opacity: 0.4 },
                ]}
              />
            </Pressable>
          ))}
        </View>
      </View>

      {/* Every layout uses the colour (the bookmark takes it as its paper), so this
          row never comes and goes. */}
      <View style={styles.colorWrap}>
        <CardColorPicker value={textColor} onChange={setTextColor} />
      </View>

      {/* Actions */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <PrimaryButton
          label={status === 'saved' ? 'Saved' : 'Save to Photos'}
          icon={status === 'saved' ? 'checkmark' : 'download-outline'}
          onPress={saveToPhotos}
          loading={status === 'working'}
          accessibilityLabel="Save to Photos"
        />

        <PrimaryButton
          label="Share"
          icon="share-social-outline"
          variant="secondary"
          size="md"
          onPress={onShare}
          accessibilityLabel="Share your reading card"
        />

        <Text
          style={[
            styles.note,
            { color: status === 'denied' || status === 'error' ? t.danger : t.textTer },
          ]}
        >
          {statusLine[status]}
        </Text>
      </View>

      </View>

      {/* Off-screen full-res capture target (not visible). Deliberately OUTSIDE the
          clamped column — it must not inherit the column's maxWidth. */}
      <View style={styles.offscreen} pointerEvents="none">
        <ShareCardCanvas
          ref={shotRef}
          layout={current}
          stats={stats}
          levelName={levelName}
          textColor={textColor}
          bookArt={art}
          width={CAPTURE_WIDTH}
        />
      </View>
    </View>
  );
}

const LAYOUT_LABEL: Record<CardLayout, string> = {
  feature: 'Feature',
  stats: 'Stats',
  route: 'Page route',
  grid: 'Stat grid',
  progress: 'Book progress',
  minimal: 'Just the number',
  streak: 'Streak',
  week: 'This week',
  pb: 'Personal best',
  bookmark: 'Bookmark',
  quote: 'Quote',
};

const ART_OPTIONS: { key: BookArt; label: string; icon: 'image-outline' | 'book-outline' | 'remove-circle-outline' }[] = [
  { key: 'cover', label: 'Cover', icon: 'image-outline' },
  { key: 'mark', label: 'Book mark', icon: 'book-outline' },
  { key: 'none', label: 'No book', icon: 'remove-circle-outline' },
];

// A control that fades out when the current card doesn't use it. Hidden, it takes
// no taps and is skipped by screen readers.
function FadeRow({ visible, style, children }: { visible: boolean; style?: object; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    o.value = reduce ? (visible ? 1 : 0) : withTiming(visible ? 1 : 0, { duration: DURATION.quick, easing: EASE.inOut });
  }, [visible, reduce, o]);
  const fade = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View
      style={[style, fade]}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

// The book picture on feature/stats: one tap steps Cover → Book mark → No book.
// It used to be two extra carousel pages ("No cover" copies of each layout).
function BookArtButton({ value, onChange, hasCover }: { value: BookArt; onChange: (v: BookArt) => void; hasCover: boolean }) {
  const t = useTheme();
  const options = ART_OPTIONS.filter((o) => hasCover || o.key !== 'cover');
  const i = Math.max(0, options.findIndex((o) => o.key === value));
  const cur = options[i];
  const next = options[(i + 1) % options.length];
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onChange(next.key);
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Book picture: ${cur.label}`}
      accessibilityHint={`Changes to ${next.label}`}
      style={({ pressed }) => [styles.artPill, { borderColor: t.border, backgroundColor: t.bgSec }, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={cur.icon} size={14} color={t.text} />
      <Text style={[styles.artPillText, { color: t.text }]} numberOfLines={1}>{cur.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  nameLine: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: 32 },
  // Pinned to the right of the centred name, so it never shifts the name or the dots.
  artPillWrap: { position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  artPill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 10, borderRadius: RADIUS.full, borderWidth: BORDER_WIDTH },
  artPillText: { fontFamily: FONTS.uiSemiBold, fontSize: 12.5, ...NO_FONT_PAD },
  column: CENTER_COLUMN_FILL,
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  fallbackText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  fallbackLink: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { fontFamily: FONTS.uiBold, fontSize: 22 },

  previewArea: { flex: 1, overflow: 'hidden', paddingVertical: 12, marginTop: 12 },
  carousel: { flex: 1 },
  carouselContent: { alignItems: 'center' },
  page: { alignItems: 'center', justifyContent: 'center' },
  previewBox: { borderRadius: RADIUS.md, overflow: 'hidden', padding: 10, alignItems: 'center', justifyContent: 'center' },
  cardWrap: {},

  controls: { paddingHorizontal: 20, paddingTop: 6, gap: 10, alignItems: 'center' },
  styleName: { fontFamily: FONTS.uiBold, fontSize: 16, ...NO_FONT_PAD },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },

  colorWrap: { paddingHorizontal: 24, paddingTop: 14 },
  footer: { paddingHorizontal: 24, paddingTop: 14, gap: 12 },
  note: { fontFamily: FONTS.uiRegular, fontSize: 12, textAlign: 'center', marginTop: 2 },
  offscreen: { position: 'absolute', left: -100000, top: 0 },
});
