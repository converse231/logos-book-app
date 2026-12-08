import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon, type IconTint } from '@/components/shared/AppIcon';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, PALETTE, INK, BORDER_WIDTH, BORDER_WIDTH_THICK, NO_FONT_PAD, genreChip, RADIUS } from '@/theme/tokens';
import { useContentWidth, useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { glide, tapPulse, DURATION, EASE } from '@/theme/motion';
import { useApi } from '@/services/ApiContext';
import { ReadingStatus, Review, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { BookCover } from '@/components/shared/BookCover';
import { PressBlock } from '@/components/shared/PressBlock';
import { PressChip } from '@/components/shared/PressChip';
import { PressRow } from '@/components/shared/PressRow';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { StarRating } from '@/components/library/StarRating';
import { plainText } from '@/lib/bookSearch';
import { getBookProgress } from '@/components/library/bookProgress';
import { FinishedDatePicker } from '@/components/library/FinishedDatePicker';
import { PageCountEditor } from '@/components/library/PageCountEditor';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { NotAnEpubError, getEbook, importEbook } from '@/lib/reader/ebooks';
import { Reveal } from '@/components/shared/Reveal';
import { extremeRatingPrompt } from '@/lib/ratingPrompt';
import { formatStars, ratingLabel } from '@/lib/ratingLabels';
import { STATUS_SHORT } from '@/lib/readingStatus';
import { HeaderIconButton, HEADER_BUTTON } from '@/components/shared/ScreenHeader';

// A curated set of tinted genre pill colours (bg + fg). Rotates by index so
// consecutive genres always get different hues without needing a genre→colour map.
const STATUSES: { key: ReadingStatus; label: string }[] = [
  { key: 'want', label: STATUS_SHORT.want },
  { key: 'tbr', label: STATUS_SHORT.tbr },
  { key: 'reading', label: STATUS_SHORT.reading },
  { key: 'finished', label: STATUS_SHORT.finished },
  { key: 'dnf', label: STATUS_SHORT.dnf },
];

type Tab = 'about' | 'reviews';

// Book detail (blueprint Section 3). Reads user_book + reviews + catalog metadata.
// Editorial hero, a session CTA, shelf status, format-aware progress, and
// About / Reviews tabs surfacing the full books-table data.
export default function BookDetail() {
  const { userBookId } = useLocalSearchParams<{ userBookId: string }>();
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();
  const reduce = useReducedMotion();
  // Hero cover is sized off the centred reading column, so a tablet gets the
  // designed 210dp cover rather than a 460dp one.
  const width = useContentWidth();

  const [ub, setUb] = useState<UserBook | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [savingStatus, setSavingStatus] = useState<ReadingStatus | null>(null);
  const [removing, setRemoving] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>('about');
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [lengthOpen, setLengthOpen] = useState(false);
  const [hasEbook, setHasEbook] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [savingRating, setSavingRating] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      // An imported EPUB lives on this phone only (lib/reader/ebooks).
      getEbook(userBookId).then((e) => alive && setHasEbook(!!e)).catch(() => {});
      api.getUserBook(userBookId)
        .then((b) => {
          if (!alive) return;
          setUb(b);
          setFavorite(b.isFavorite);
          // Outside the outer .catch (it isn't returned into that chain), so it
          // needs its own — otherwise a failed read left the reviews skeleton up.
          api.getReviews(b.book.id).then((r) => alive && setReviews(r)).catch(() => alive && setReviews([]));
        })
        .catch(() => alive && setError(true));
      return () => {
        alive = false;
      };
    }, [api, userBookId, nonce])
  );

  // The signed-in user's id — used to find their own review (rating + body).
  useEffect(() => {
    let alive = true;
    api.getProfile().then((p) => alive && setUserId(p.id)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [api]);

  if (error && !ub) {
    return (
      <ScreenBackground>
        <View style={[styles.errorTopBar, { paddingTop: insets.top + 6 }]}>
          <HeaderIconButton onPress={() => router.navigate('/(tabs)/library' as Href)} />
        </View>
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      </ScreenBackground>
    );
  }

  if (!ub) {
    return (
      <ScreenBackground>
        <BookDetailSkeleton topInset={insets.top + 6} coverW={Math.min(210, width * 0.56)} />
      </ScreenBackground>
    );
  }

  const { book, format, status } = ub;
  const prog = getBookProgress(ub);
  const coverW = Math.min(210, width * 0.56);

  const setStatus = async (next: ReadingStatus) => {
    if (next === status || savingStatus) return;
    Haptics.selectionAsync();
    // Finishing a book asks for the month/year first, so backfilled reads land in
    // the right period on stats. Other transitions stamp "now" immediately.
    if (next === 'finished') {
      setDatePickerOpen(true);
      return;
    }
    setSavingStatus(next);
    try {
      const updated = await api.updateBookStatus(ub.id, next);
      setUb(updated);
    } finally {
      setSavingStatus(null);
    }
  };

  // Confirmed from the month/year picker — backdates (or re-dates) the finish.
  const finishWithDate = async (iso: string) => {
    setDatePickerOpen(false);
    Haptics.selectionAsync();
    setSavingStatus('finished');
    try {
      const updated = await api.updateBookStatus(ub.id, 'finished', iso);
      setUb(updated);
    } finally {
      setSavingStatus(null);
    }
  };

  const removeFromLibrary = () => {
    Alert.alert(
      'Remove from library',
      `Remove "${book.title}" from your library?\n\nThis also deletes any reading sessions logged for it. Your XP, level, and streak are not affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            try {
              await api.removeBook(ub.id);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              router.navigate('/(tabs)/library' as Href);
            } catch {
              setRemoving(false);
              Alert.alert('Could not remove', 'Something went wrong. Please try again.');
            }
          },
        },
      ]
    );
  };

  const length = lengthLabel(ub);
  const ratingCount = reviews.length;
  const ratingAvg = ratingCount > 0 ? reviews.reduce((s, r) => s + r.rating, 0) / ratingCount : 0;
  // Genre deliberately NOT repeated here — it already has its own chip below, and
  // the same word twice in three lines is the kind of thing that reads as clutter.
  const meta = [length].filter(Boolean) as string[];
  const blurb = plainText(book.description);

  const startSession = () => router.push(`/session/${ub.id}` as Href);

  // Read in the app, or import the EPUB first (system file picker → a copy on
  // this phone). Opens the reader straight after a successful import.
  const openReader = async () => {
    if (hasEbook) {
      router.push(`/reader/${ub.id}` as Href);
      return;
    }
    try {
      const e = await importEbook(ub.id);
      if (!e) return; // cancelled
      setHasEbook(true);
      router.push(`/reader/${ub.id}` as Href);
    } catch (err) {
      if (err instanceof NotAnEpubError) {
        Alert.alert('That isn’t an EPUB', 'Quire opens .epub files. Pick a DRM-free EPUB.');
      } else {
        console.warn('[book] EPUB import failed', err);
        Alert.alert('Couldn’t import that file', 'Please try again.');
      }
    }
  };
  const writeReview = () =>
    router.push(`/(modals)/review?bookId=${book.id}&title=${encodeURIComponent(book.title)}` as Href);

  // Google Play's UGC policy requires an in-app way to report objectionable
  // content. Reporting also hides that reader's reviews from you — enforced in RLS,
  // so it holds on every surface — because a report that visibly does nothing is
  // what makes people stop reporting.
  const reportReview = (r: Review) => {
    const REASONS = ['Hate speech or harassment', 'Sexual or violent content', 'Spam or advertising', 'Spoilers not marked'];
    Alert.alert(
      'Report this review?',
      "Tell us what's wrong with it. We'll review it, and you won't see this reader's reviews again.",
      [
        ...REASONS.map((reason) => ({
          text: reason,
          onPress: async () => {
            try {
              await api.reportReview(r.id, r.userId, reason);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              // Drop it from view immediately; the next fetch won't return it either.
              setReviews((list) => list.filter((x) => x.userId !== r.userId));
              Alert.alert('Reported', "Thanks — we'll take a look. You won't see this reader's reviews again.");
            } catch {
              Alert.alert('Could not report', 'Something went wrong. Please try again.');
            }
          },
        })),
        { text: 'Cancel', style: 'cancel' as const },
      ]
    );
  };

  const shareReview = (r: Review) => {
    Haptics.selectionAsync();
    router.push({
      pathname: '/(modals)/share-review',
      params: {
        rating: String(r.rating),
        body: r.body ?? '',
        bookTitle: book.title,
        author: book.authors[0] ?? '',
        cover: book.coverUrl ?? '',
        reviewer: r.userId === selfId ? 'You' : r.userName ?? 'A reader',
        format,
      },
    } as unknown as Href);
  };

  // Until the profile id loads, fall back to the mock id so mock mode still
  // recognises the user's own review.
  const selfId = userId ?? 'mock-user-1';
  const myReview = reviews.find((r) => r.userId === selfId);
  const myRating = myReview?.rating ?? 0;
  // Only asked once, and only while there are no words yet — once they've written
  // something the ask is answered and the author banner takes the slot instead.
  const ratingPrompt = myReview?.body ? null : extremeRatingPrompt(myRating);

  // Quick star-only rating, separate from a written review. Preserves any words
  // the reader already posted (and the spoiler flag) so a star-tap never wipes them.
  const rateBook = async (next: number) => {
    if (savingRating) return;
    setSavingRating(true);
    try {
      const updated = await api.writeReview(book.id, next, myReview?.body ?? undefined, myReview?.containsSpoilers ?? false);
      setReviews((prev) => [updated, ...prev.filter((r) => r.userId !== updated.userId)]);
      // Goodreads-style: rating a book marks it finished (writeReview already did
      // this server-side) — reflect it locally so the shelf/status update instantly.
      setUb((prev) => (prev && prev.status !== 'finished' ? { ...prev, status: 'finished', finishedAt: new Date().toISOString() } : prev));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Could not save rating', 'Please try again.');
    } finally {
      setSavingRating(false);
    }
  };

  // Short values become compact half-tiles; long ones (publisher, ISBN) get a
  // full-width tile so nothing truncates. Genres live in the chips above.
  const compactDetails: DetailItem[] = [
    book.publishedYear ? { icon: 'calendar-outline', label: 'Published', value: String(book.publishedYear) } : null,
    // Page length is editable (an edition's real count, or where the story ends);
    // audiobook length stays read-only.
    format !== 'audiobook'
      ? { icon: 'reader-outline', label: 'Length', value: length ?? 'Not set', onPress: () => setLengthOpen(true) }
      : length ? { icon: 'time-outline', label: 'Length', value: length } : null,
    { icon: formatIcon(format), label: 'Format', value: formatLabel(format) },
    book.language ? { icon: 'globe-outline', label: 'Language', value: languageLabel(book.language) } : null,
  ].filter(Boolean) as DetailItem[];
  const wideDetails: DetailItem[] = [
    book.publisher ? { icon: 'business-outline', label: 'Publisher', value: book.publisher } : null,
    book.isbn13 ? { icon: 'barcode-outline', label: 'ISBN', value: book.isbn13 } : null,
  ].filter(Boolean) as DetailItem[];

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <RoundBtn icon="chevron-back" label="Back" onPress={() => router.navigate('/(tabs)/library' as Href)} t={t} />
          <View style={styles.topRight}>
            {/* Only a finished book has a story about how it was read. */}
            {status === 'finished' ? (
              <RoundBtn
                icon="bar-chart"
                tint="accent"
                label="See the reading report for this book"
                onPress={() =>
                  router.push(`/book-report?userBookId=${encodeURIComponent(ub.id)}` as Href)
                }
                t={t}
              />
            ) : null}
            <RoundBtn
              icon={favorite ? 'heart' : 'heart-outline'}
              label={favorite ? 'Remove from favorites' : 'Add to favorites'}
              color={favorite ? t.danger : t.text}
              active={favorite}
              onPress={async () => {
                Haptics.selectionAsync();
                const next = !favorite;
                setFavorite(next); // optimistic
                try {
                  await api.setFavorite(ub.id, next);
                } catch {
                  setFavorite(!next); // revert on failure
                }
              }}
              t={t}
            />
          </View>
        </View>

        {/* Hero */}
        <Reveal index={0}>
          <View style={styles.hero}>
            <View style={styles.coverShadow}>
              <BookCover url={book.coverUrl} title={book.title} format={format} showFormatBadge width={coverW} />
            </View>
          </View>
        </Reveal>

        {/* Primary action */}
        <Reveal index={1}>
          {status !== 'finished' ? (
            <CTAButton
              label={status === 'reading' ? 'Continue reading' : 'Start a session'}
              icon="play"
              onPress={startSession}
            />
          ) : (
            // One row, not two. This used to be a static "Finished today" banner
            // with a separate editable "Finished Aug 2026" row further down the
            // page — the same fact stated twice, one of them actionable. Now the
            // banner IS the control.
            <PressRow
              onPress={() => setDatePickerOpen(true)}
              accessibilityLabel={`Finished ${ub.finishedAt ? monthYearLabel(ub.finishedAt) : ''}. Edit finish date`}
              tint={[t.accentMuted, t.bgTer]}
              containerStyle={styles.bannerWrap}
              style={styles.finishedRow}
            >
              <Ionicons name="checkmark-circle" size={20} color={t.accentText} />
              <Text style={[styles.finishedText, { color: t.accentText }]}>
                Finished{ub.finishedAt ? ` ${monthYearLabel(ub.finishedAt)}` : ''}
              </Text>
              <Ionicons name="pencil" size={14} color={t.accentText} />
            </PressRow>
          )}

        </Reveal>

        {/* Read the EPUB in the app. Not for audiobooks. */}
        {format !== 'audiobook' ? (
          <Reveal index={1}>
            <View style={styles.readerBlock}>
              <PrimaryButton
                label={hasEbook ? 'Read in Quire' : 'Import an EPUB'}
                icon="book"
                variant="secondary"
                size="md"
                onPress={openReader}
                accessibilityLabel={hasEbook ? 'Read this book in Quire' : 'Import an EPUB file to read in Quire'}
              />
              {hasEbook ? null : (
                <Text style={[styles.readerNote, { color: t.textTer }]}>
                  DRM-free EPUB files only. Kindle and Apple Books purchases can’t be opened.
                </Text>
              )}
            </View>
          </Reveal>
        ) : null}

        {/* Identity */}
        <View>
          <View style={styles.identity}>
            {meta.length > 0 ? (
              <View style={styles.metaRow}>
                {meta.map((m, i) => (
                  <View key={m} style={styles.metaItem}>
                    <Text style={[styles.metaText, { color: t.textSec }]}>{m}</Text>
                    {i < meta.length - 1 ? <View style={[styles.metaDot, { backgroundColor: t.textTer }]} /> : null}
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={[styles.title, { color: t.text }]}>{book.title}</Text>
            {book.subtitle ? (
              <Text style={[styles.subtitle, { color: t.textSec }]} numberOfLines={2}>
                {book.subtitle}
              </Text>
            ) : null}
            {book.authors[0] ? (
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  router.push(`/author?name=${encodeURIComponent(book.authors[0])}` as Href);
                }}
                hitSlop={8}
                accessibilityRole="link"
                accessibilityLabel={`About ${book.authors[0]} and their other books`}
                style={({ pressed }) => [styles.authorLink, pressed && { opacity: 0.6 }]}
              >
                <Text style={[styles.author, { color: t.accentText }]} numberOfLines={2}>
                  {book.authors.join(', ')}
                </Text>
                <Ionicons name="chevron-forward" size={14} color={t.accentText} />
              </Pressable>
            ) : null}
            {ub.seriesName ? (
              <Text style={[styles.series, { color: t.textTer }]}>
                {ub.seriesName}
                {ub.seriesNumber ? ` · Book ${ub.seriesNumber}` : ''}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Chips: rating + genres */}
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipScroll}
            contentContainerStyle={styles.chipRow}
          >
            {ratingCount > 0 ? (
              <Pressable
                onPress={() => setTab('reviews')}
                accessibilityRole="button"
                accessibilityLabel={`Rated ${ratingAvg.toFixed(1)} from ${ratingCount} reviews`}
                style={[styles.chip, { backgroundColor: 'rgba(255,197,61,0.14)' }]}
              >
                <AppIcon name="star" tint="gold" size={14} />
                <Text style={[styles.chipText, { color: t.gold }]}>
                  {ratingAvg.toFixed(1)} ({ratingCount})
                </Text>
              </Pressable>
            ) : null}
            {book.genres.map((g, i) => {
              const { bg, fg } = genreChip(i, t.mode);
              return (
                <View key={g} style={[styles.chip, { backgroundColor: bg }]}>
                  <Text style={[styles.chipText, { color: fg }]}>{g}</Text>
                </View>
              );
            })}
          </ScrollView>
        </View>

        {/* Your rating — quick, words-optional. A written review is a separate step.
            No card around it any more: a bordered box with the stars crammed left
            and a small link right left a dead gutter down the middle. Centred and
            full-width, the stars are the widest thing on the row and the button
            below actually reads as the next step. */}
        <View>
          <View style={styles.rateBlock}>
            <Text style={[styles.sectionLabel, { color: t.textSec }]}>YOUR RATING</Text>
            <StarRating value={myRating} onChange={rateBook} allowHalf size={34} />
            <Text style={[styles.rateHint, { color: myRating > 0 ? t.text : t.textTer }]}>
              {savingRating
                ? 'Saving…'
                : myRating > 0
                ? `${formatStars(myRating)} · ${ratingLabel(myRating)}`
                : 'Tap a star to rate'}
            </Text>
            {/* Secondary on purpose: 'Continue reading' is this screen's one primary.
                Two identical coral blocks stacked read as two equal choices. */}
            <PressBlock
              onPress={writeReview}
              accessibilityLabel={myReview?.body ? 'Edit your written review' : 'Write a review'}
              containerStyle={styles.reviewBtnWrap}
              style={[styles.reviewBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
            >
              <Ionicons name="create-outline" size={18} color={t.text} />
              <Text style={[styles.reviewBtnText, { color: t.text }]}>{myReview?.body ? 'EDIT REVIEW' : 'WRITE A REVIEW'}</Text>
            </PressBlock>
          </View>
        </View>

        {/* A 1★ or 5★ is a strong opinion, and the seconds right after giving it are
            the only ones where someone wants to explain it. Slides in rather than
            pops — the stars already celebrated. */}
        {ratingPrompt ? (
          <Animated.View key={ratingPrompt.title} entering={reduce ? undefined : FadeInDown.duration(280).easing(EASE.out)}>
            <PressRow
              onPress={writeReview}
              accessibilityLabel={ratingPrompt.title}
              tint={[t.accentMuted, t.bgTer]}
              containerStyle={styles.bannerWrap}
              style={styles.promptRow}
            >
              <Ionicons name="chatbubble-ellipses" size={18} color={t.accentText} />
              <View style={styles.promptCopy}>
                <Text style={[styles.promptTitle, { color: t.accentText }]}>{ratingPrompt.title}</Text>
                <Text style={[styles.promptBody, { color: t.textSec }]}>{ratingPrompt.body}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.accentText} />
            </PressRow>
          </Animated.View>
        ) : null}

        {/* Loved it — surface more by the same author on a high rating. */}
        {myRating >= 4.5 && book.authors[0] && !ratingPrompt ? (
          <View>
            <PressRow
              onPress={() => router.push(`/author?name=${encodeURIComponent(book.authors[0])}` as Href)}
              accessibilityLabel={`See more books by ${book.authors[0]}`}
              tint={[t.accentMuted, t.bgTer]}
              containerStyle={styles.bannerWrap}
              style={styles.authorBanner}
            >
              <AppIcon name="sparkles" tint="accent" size={18} />
              <Text style={[styles.authorBannerText, { color: t.accentText }]} numberOfLines={1}>
                Loved it? More by {book.authors[0]}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={t.accentText} />
            </PressRow>
          </View>
        ) : null}

        {/* Shelf status. Five pills across a phone gave every one of them about
            60dp and clipped "Finished" — so they wrap to a three-column grid, with
            maxWidth stopping the second row's two from stretching to double width. */}
        <View>
          <Text style={[styles.sectionLabel, styles.shelfLabel, { color: t.textSec }]}>SHELF</Text>
          <View style={styles.statusRow}>
            {STATUSES.map((s) => {
              const active = s.key === status;
              return (
                <PressChip
                  key={s.key}
                  selected={active}
                  onPress={() => setStatus(s.key)}
                  accessibilityLabel={s.label}
                  containerStyle={styles.statusCell}
                  style={[
                    styles.statusPill,
                    { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentMuted : 'transparent' },
                  ]}
                >
                  {savingStatus === s.key ? (
                    <ActivityIndicator size="small" color={t.accentText} />
                  ) : (
                    <Text style={[styles.statusText, { color: active ? t.accentText : t.textSec }]} numberOfLines={1}>{s.label}</Text>
                  )}
                </PressChip>
              );
            })}
          </View>
        </View>

        {/* Progress */}
        {(status === 'reading' || status === 'dnf') && prog.max > 0 ? (
          <View>
            <View style={styles.progressBlock}>
              <ProgressBar value={prog.pct} max={1} height={8} animateOnMount={false} />
              <Text style={[styles.progressText, { color: t.textTer }]}>
                {prog.isAudio
                  ? `${Math.round(prog.value)} of ${Math.round(prog.max)} min · ${Math.round(prog.pct * 100)}%`
                  : `Page ${prog.value} of ${prog.max} · ${Math.round(prog.pct * 100)}%`}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Tabs */}
        <View>
          <View style={styles.tabs}>
            {(['about', 'reviews'] as Tab[]).map((key) => {
              const active = key === tab;
              return (
                <Pressable
                  key={key}
                  onPress={() => setTab(key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [styles.tab, { borderBottomColor: active ? t.accent : 'transparent' }, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.tabText, { color: active ? t.text : t.textSec }]}>
                    {key === 'about' ? 'About' : `Reviews${ratingCount ? ` (${ratingCount})` : ''}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Tab content */}
        {/* Keyed on the tab: a short crossfade instead of the body (and page
            height) swapping in one frame. */}
        <Animated.View key={tab} entering={reduce ? undefined : FadeIn.duration(180).easing(EASE.out)}>
        {tab === 'about' ? (
          <View style={styles.tabBody}>
            {blurb ? (
              <>
                <Text style={[styles.body, { color: t.text }]} numberOfLines={descExpanded ? undefined : 5}>
                  {blurb}
                </Text>
                {blurb.length > 220 ? (
                  <Pressable onPress={() => setDescExpanded((v) => !v)} hitSlop={6} accessibilityRole="button">
                    <Text style={[styles.moreLink, { color: t.accentText }]}>{descExpanded ? 'Show less' : 'Show more'}</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}

            <View style={styles.detailWrap}>
              <View style={styles.detailGrid}>
                {compactDetails.map((d) => (
                  <DetailTile key={d.label} icon={d.icon} label={d.label} value={d.value} onPress={d.onPress} t={t} />
                ))}
              </View>
              {wideDetails.map((d) => (
                <DetailTile key={d.label} icon={d.icon} label={d.label} value={d.value} t={t} wide />
              ))}
            </View>

            {/* Destructive: remove this book from the shelf (confirm dialog). */}
            <Pressable
              onPress={removeFromLibrary}
              disabled={removing}
              accessibilityRole="button"
              accessibilityLabel="Remove from library"
              style={[styles.removeBtn, { borderColor: t.danger, opacity: removing ? 0.6 : 1 }]}
            >
              {removing ? (
                <ActivityIndicator size="small" color={t.danger} />
              ) : (
                <>
                  <AppIcon name="trash" tint="danger" size={18} />
                  <Text style={[styles.removeText, { color: t.danger }]}>Remove from library</Text>
                </>
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.tabBody}>
            {ratingCount > 0 ? (
              <View style={[styles.ratingSummary, { borderBottomColor: t.border }]}>
                <Text style={[styles.ratingBig, { color: t.text }]}>{ratingAvg.toFixed(1)}</Text>
                <View style={styles.ratingSummaryInfo}>
                  <StarRating value={ratingAvg} size={16} />
                  <Text style={[styles.ratingCount, { color: t.textSec }]}>
                    {ratingCount} {ratingCount === 1 ? 'review' : 'reviews'}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={[styles.noReviews, { color: t.textSec }]}>
                No reviews yet. Be the first to share what you thought.
              </Text>
            )}

            {reviews.filter((r) => r.body?.trim()).map((r) => (
              <ReviewRow
                key={r.id}
                review={r}
                isMine={r.userId === selfId}
                revealed={revealed.has(r.id)}
                onReveal={() => setRevealed((s) => new Set(s).add(r.id))}
                onShare={() => shareReview(r)}
                onReport={() => reportReview(r)}
                t={t}
              />
            ))}

            <Pressable
              onPress={writeReview}
              accessibilityRole="button"
              accessibilityLabel={myReview?.body ? 'Edit your review' : 'Write a review'}
              style={[styles.writeBtn, { borderColor: t.border }]}
            >
              <Ionicons name="create-outline" size={18} color={t.text} />
              <Text style={[styles.writeText, { color: t.text }]}>{myReview?.body ? 'Edit your review' : 'Write a review'}</Text>
            </Pressable>
          </View>
        )}
        </Animated.View>
      </ScrollView>

      <FinishedDatePicker
        visible={datePickerOpen}
        initialISO={ub.finishedAt}
        onClose={() => setDatePickerOpen(false)}
        onConfirm={finishWithDate}
      />
      <PageCountEditor
        visible={lengthOpen}
        current={ub.pageCountOverride ?? book.pageCount}
        catalog={book.pageCount}
        onClose={() => setLengthOpen(false)}
        onSave={async (pageCount) => {
          try {
            setUb(await api.setPageCount(ub.id, pageCount));
            setLengthOpen(false);
          } catch (e) {
            console.warn('[book] could not save the length', e);
            Alert.alert('Could not save the length', 'Please try again.');
          }
        }}
      />
    </ScreenBackground>
  );
}

// "Mon YYYY" for the finish-date row (e.g. "Mar 2026").
function monthYearLabel(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

// ── Module-level pieces (stable identity → no remount/replay on re-render) ──


// Layout-shaped placeholder mirroring the detail hero, CTA, title, chips, tabs.
function BookDetailSkeleton({ topInset, coverW }: { topInset: number; coverW: number }) {
  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: topInset, paddingBottom: 36 }]}
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
    >
      <View style={styles.topBar}>
        <Skeleton width={42} height={42} radius={14} />
        <Skeleton width={42} height={42} radius={14} />
      </View>
      <View style={styles.skelHero}>
        <Skeleton width={coverW} height={coverW / 0.66} radius={14} />
      </View>
      <Skeleton width="100%" height={56} radius={14} />
      <View style={styles.skelIdentity}>
        <Skeleton width={120} height={13} />
        <Skeleton width={240} height={28} />
        <Skeleton width={160} height={15} />
      </View>
      <View style={styles.skelChips}>
        <Skeleton width={90} height={34} radius={14} />
        <Skeleton width={120} height={34} radius={14} />
        <Skeleton width={80} height={34} radius={14} />
      </View>
      <View style={styles.statusRow}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} width="18%" height={42} radius={14} />
        ))}
      </View>
    </ScrollView>
  );
}

function RoundBtn({
  icon,
  label,
  onPress,
  t,
  color,
  active = false,
  tint,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  t: ReturnType<typeof useTheme>;
  color?: string;
  /** Serve the painted variant of this glyph where art exists (see AppIcon).
   *  Omit for the font glyph. */
  tint?: IconTint;
  /** Toggles (the heart) pop when they switch ON — a state change, not a tap. */
  active?: boolean;
}) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  const pop = useSharedValue(1);

  // Skips the first run: a book that was already a favourite shouldn't have its
  // heart bounce every time the screen opens.
  const mounted = useRef(false);
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (first || reduce || !active) return;
    pop.value = tapPulse(1.14);
  }, [active, reduce, pop]);

  // 10%, not the 3% a full-width row gets: on a 42dp target a subtle dent is no
  // dent at all.
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: pop.value * (1 - p.value * 0.1) }] }));

  return (
    <Animated.View style={anim}>
      <Pressable
        onPressIn={() => {
          if (!reduce) p.value = withTiming(1, { duration: 70 });
        }}
        onPressOut={() => {
          if (!reduce) p.value = glide(0, DURATION.release);
        }}
        onPress={onPress}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.roundBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
      >
        {tint ? (
          <AppIcon name={icon} tint={tint} size={20} />
        ) : (
          <Ionicons name={icon} size={icon === 'chevron-back' ? 22 : 20} color={color ?? t.text} />
        )}
      </Pressable>
    </Animated.View>
  );
}

function CTAButton({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  return (
    <View style={styles.ctaWrap}>
      <PressBlock onPress={onPress} accessibilityLabel={label} style={styles.cta}>
        <Ionicons name={icon} size={20} color={PALETTE.onAccent} />
        <Text style={styles.ctaText}>{label.toUpperCase()}</Text>
      </PressBlock>
    </View>
  );
}

type DetailItem = { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress?: () => void };

function DetailTile({
  icon,
  label,
  value,
  onPress,
  t,
  wide = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  onPress?: () => void;
  t: ReturnType<typeof useTheme>;
  wide?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={!!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}: ${value}. Edit` : undefined}
      style={({ pressed }) => [
        styles.dTile,
        { backgroundColor: t.bgSec, borderColor: t.border },
        wide ? styles.dTileWide : styles.dTileHalf,
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={[styles.dIcon, { backgroundColor: t.bgTer }]}>
        {/* Every About row is coral at 16px, so one tint covers the lot. Rows whose
            glyph has no art yet (audiobook length's clock, say) fall through to the
            font on their own. */}
        <AppIcon name={icon} tint="accent" size={16} color={t.accentText} />
      </View>
      <View style={styles.dText}>
        <Text style={[styles.dValue, { color: t.text }]} numberOfLines={wide ? 1 : 2}>
          {value}
        </Text>
        <Text style={[styles.dLabel, { color: t.textSec }]}>{label}</Text>
      </View>
      {onPress ? <Ionicons name="pencil" size={13} color={t.textTer} /> : null}
    </Pressable>
  );
}

function ReviewRow({
  review,
  isMine,
  revealed,
  onReveal,
  onShare,
  onReport,
  t,
}: {
  review: Review;
  isMine: boolean;
  revealed: boolean;
  onReveal: () => void;
  onShare: () => void;
  onReport: () => void;
  t: ReturnType<typeof useTheme>;
}) {
  const hidden = review.containsSpoilers && !revealed;
  return (
    <View style={[styles.reviewRow, { borderTopColor: t.border }]}>
      <View style={styles.reviewMeta}>
        <StarRating value={review.rating} size={14} />
        <Text style={[styles.reviewName, { color: t.text }]} numberOfLines={1}>
          {isMine ? 'Your review' : review.userName ?? 'Reader'}
        </Text>
        <Text style={[styles.reviewDate, { color: t.textTer }]}>{relativeDate(review.createdAt)}</Text>
        <Pressable onPress={onShare} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share this review" style={styles.reviewIcon}>
          <Ionicons name="share-social-outline" size={16} color={t.accentText} />
        </Pressable>
        {/* Reporting your own review would only hide it from yourself. */}
        {!isMine ? (
          <Pressable onPress={onReport} hitSlop={8} accessibilityRole="button" accessibilityLabel="Report this review" style={[styles.reviewIcon, styles.reviewIconGap]}>
            <Ionicons name="flag-outline" size={16} color={t.textTer} />
          </Pressable>
        ) : null}
      </View>
      {review.body ? (
        hidden ? (
          <Pressable onPress={onReveal} accessibilityRole="button" accessibilityLabel="Reveal spoiler">
            <Text style={[styles.spoiler, { color: t.gold }]}>Contains spoilers. Tap to reveal.</Text>
          </Pressable>
        ) : (
          <Text style={[styles.reviewBody, { color: t.textSec }]}>{review.body}</Text>
        )
      ) : null}
    </View>
  );
}

function lengthLabel(ub: UserBook): string | null {
  if (ub.format === 'audiobook') {
    const m = ub.totalDurationMinutes ?? ub.book.durationMinutes;
    if (!m) return null;
    const h = Math.floor(m / 60);
    const min = m % 60;
    return min ? `${h}h ${min}m` : `${h}h`;
  }
  const p = ub.pageCountOverride ?? ub.book.pageCount;
  return p ? `${p} pages` : null;
}

function formatLabel(f: string): string {
  return f === 'audiobook' ? 'Audiobook' : f === 'ebook' ? 'E-book' : 'Physical';
}

function formatIcon(f: string): keyof typeof Ionicons.glyphMap {
  return f === 'audiobook' ? 'headset-outline' : f === 'ebook' ? 'tablet-portrait-outline' : 'book-outline';
}

function languageLabel(code: string): string {
  return code === 'en' ? 'English' : code.toUpperCase();
}

function relativeDate(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

const styles = StyleSheet.create({
  // 28dp box + 8dp hitSlop = 44pt, and a gap so Share and Report (side by side
  // next to the date) are not one fat-finger apart.
  reviewIcon: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  reviewIconGap: { marginLeft: 6 },
  content: { paddingHorizontal: 18, gap: 16 },
  errorTopBar: { paddingHorizontal: 18 },
  skelHero: { alignItems: 'center', paddingVertical: 8 },
  skelIdentity: { alignItems: 'center', gap: 8 },
  skelChips: { flexDirection: 'row', gap: 8 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Same footprint as ScreenHeader's button; RoundBtn keeps its own press-scale.
  roundBtn: { width: HEADER_BUTTON, height: HEADER_BUTTON, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },

  hero: { alignItems: 'center', justifyContent: 'flex-end', paddingTop: 8, marginBottom: 2 },
  coverShadow: {
    borderRadius: RADIUS.md,
    ...({ boxShadow: '4px 4px 0px #241E19' } as const),
  },

  ctaWrap: { position: 'relative' },
  readerBlock: { gap: 8 },
  readerNote: { fontFamily: FONTS.uiRegular, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  cta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, borderColor: INK, backgroundColor: PALETTE.accent,
  },
  ctaText: { fontFamily: FONTS.uiBold, fontSize: 16, letterSpacing: 1, color: PALETTE.onAccent, ...NO_FONT_PAD },
  finishedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16 },
  finishedText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },

  identity: { alignItems: 'center', gap: 5, paddingHorizontal: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaDot: { width: 3, height: 3, borderRadius: RADIUS.md },
  metaText: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  title: { fontFamily: FONTS.displayBold, fontSize: 28, lineHeight: 32, textAlign: 'center', marginTop: 4 },
  subtitle: { fontFamily: FONTS.uiRegular, fontSize: 14, textAlign: 'center', lineHeight: 19 },
  authorLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, marginTop: 4, alignSelf: 'center' },
  author: { fontFamily: FONTS.uiSemiBold, fontSize: 15, textAlign: 'center', textDecorationLine: 'underline' },
  series: { fontFamily: FONTS.uiMedium, fontSize: 12 },

  chipScroll: { marginHorizontal: -18 },
  chipRow: { paddingHorizontal: 18, gap: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: RADIUS.md },
  chipText: { fontFamily: FONTS.uiSemiBold, fontSize: 13, ...NO_FONT_PAD },

  sectionLabel: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  rateBlock: { alignItems: 'center', gap: 9 },
  rateHint: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  // alignSelf/margins belong on the wrapper — on the face they'd shear the block
  // off its own hard shadow.
  reviewBtnWrap: { alignSelf: 'stretch', marginTop: 3 },
  reviewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, minHeight: 50,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, borderColor: INK,
  },
  reviewBtnText: { fontFamily: FONTS.uiBold, fontSize: 14, letterSpacing: 1, color: PALETTE.onAccent, ...NO_FONT_PAD },

  // The rounded fill lives on the wrapper (it's what animates); the row inside
  // only carries layout.
  bannerWrap: { borderRadius: RADIUS.md, overflow: 'hidden' },
  authorBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 14 },
  authorBannerText: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13.5 },

  promptRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14 },
  promptCopy: { flex: 1, gap: 2 },
  promptTitle: { fontFamily: FONTS.uiBold, fontSize: 14 },
  promptBody: { fontFamily: FONTS.uiRegular, fontSize: 12.5, lineHeight: 17 },

  shelfLabel: { marginBottom: 8 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // basis 31% fits three per row; maxWidth keeps the last row's two from growing
  // to fill the whole width and breaking the grid.
  statusCell: { flexBasis: '31%', flexGrow: 1, maxWidth: '32%' },
  statusPill: { height: 42, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  statusText: { fontFamily: FONTS.uiSemiBold, fontSize: 13, ...NO_FONT_PAD },

  progressBlock: { gap: 8 },
  progressText: { fontFamily: FONTS.uiMedium, fontSize: 12, fontVariant: ['tabular-nums'] },

  tabs: { flexDirection: 'row', gap: 22, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'transparent' },
  tab: { paddingBottom: 10, borderBottomWidth: 2 },
  tabText: { fontFamily: FONTS.uiSemiBold, fontSize: 16, ...NO_FONT_PAD },

  tabBody: { gap: 14, marginTop: -2 },
  body: { fontFamily: FONTS.uiRegular, fontSize: 14.5, lineHeight: 22 },
  moreLink: { fontFamily: FONTS.uiSemiBold, fontSize: 13, marginTop: -6 },
  detailWrap: { gap: 10 },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  dTile: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth },
  dTileHalf: { width: '48.5%' },
  dTileWide: { width: '100%' },
  dIcon: { width: 32, height: 32, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  dText: { flex: 1, gap: 1 },
  dValue: { fontFamily: FONTS.uiBold, fontSize: 15 },
  dLabel: { fontFamily: FONTS.uiMedium, fontSize: 11.5 },

  ratingSummary: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  ratingBig: { fontFamily: FONTS.uiBold, fontSize: 44, fontVariant: ['tabular-nums'] },
  ratingSummaryInfo: { gap: 4 },
  ratingCount: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  noReviews: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  reviewRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, gap: 8 },
  reviewMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reviewName: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  reviewDate: { fontFamily: FONTS.uiRegular, fontSize: 12 },
  reviewBody: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  spoiler: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  writeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: RADIUS.md, borderWidth: 1, marginTop: 4 },
  writeText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  removeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, marginTop: 20 },
  removeText: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
});
