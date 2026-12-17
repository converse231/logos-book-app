import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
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
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { glide, tapPulse, DURATION, EASE } from '@/theme/motion';
import { useApi } from '@/services/ApiContext';
import { ReadingStatus, Review, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { BookCover } from '@/components/shared/BookCover';
import { PressBlock } from '@/components/shared/PressBlock';
import { PressRow } from '@/components/shared/PressRow';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { StarRating } from '@/components/library/StarRating';
import { plainText } from '@/lib/bookSearch';
import { getBookProgress } from '@/components/library/bookProgress';
import { FinishedDatePicker } from '@/components/library/FinishedDatePicker';
import { PageCountEditor } from '@/components/library/PageCountEditor';
import { Card } from '@/components/shared/Card';
import { SectionHeader } from '@/components/shared/SectionHeader';
import { GetThisBook } from '@/components/library/GetThisBook';
import { FileTooLargeError, MAX_BOOK_MB, NotAnEpubError, getEbook, importEbook } from '@/lib/reader/ebooks';
import { Reveal } from '@/components/shared/Reveal';
import { extremeRatingPrompt } from '@/lib/ratingPrompt';
import { formatStars, ratingLabel } from '@/lib/ratingLabels';
import { STATUS_LABEL, STATUS_SHORT } from '@/lib/readingStatus';
import { HeaderIconButton, HEADER_BUTTON } from '@/components/shared/ScreenHeader';

// The shelf statuses, in the order a book moves through them.
const STATUSES: { key: ReadingStatus; label: string }[] = [
  { key: 'want', label: STATUS_SHORT.want },
  { key: 'tbr', label: STATUS_SHORT.tbr },
  { key: 'reading', label: STATUS_SHORT.reading },
  { key: 'finished', label: STATUS_SHORT.finished },
  { key: 'dnf', label: STATUS_SHORT.dnf },
];

// Book detail (blueprint Section 3), redesigned 2026-12-09. One scroll, in the
// order a reader uses it:
//   1. which book — cover beside title, author, one facts line, the rating;
//   2. your copy — shelf status (one button → a sheet), where you are, and the
//      ONE thing to do next (open the EPUB if it's in Quire, else time a session;
//      the reading report once it's finished);
//   3. your rating — stars, and the only "write a review" link;
//   4. about — the blurb and plain label/value details;
//   5. reviews — the first three, then "show all".
// The rare and the destructive (remove from library) live in the … menu.
export default function BookDetail() {
  const { userBookId } = useLocalSearchParams<{ userBookId: string }>();
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const fabScroll = useFabScroll();
  const reduce = useReducedMotion();

  const [ub, setUb] = useState<UserBook | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [savingStatus, setSavingStatus] = useState<ReadingStatus | null>(null);
  const [removing, setRemoving] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [statusOpen, setStatusOpen] = useState(false);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Where the Reviews section starts, for the rating link in the hero.
  const reviewsY = useRef(0);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [lengthOpen, setLengthOpen] = useState(false);
  const [hasEbook, setHasEbook] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [savingRating, setSavingRating] = useState(false);
  // A double tap opened the file picker twice. Declared up here with the other
  // hooks: below the early returns it ran only once the book had loaded, which
  // changed the hook count between renders and crashed every book page.
  const importing = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      // An imported EPUB lives on this phone only (lib/reader/ebooks).
      getEbook(userBookId).then((e) => alive && setHasEbook(!!e)).catch((e) => console.warn('[book] ebook check failed', e));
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
    api.getProfile().then((p) => alive && setUserId(p.id)).catch((e) => console.warn('[book] profile not loaded; rating waits for it', e));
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
        <BookDetailSkeleton topInset={insets.top + 6} />
      </ScreenBackground>
    );
  }

  const { book, format, status } = ub;
  const prog = getBookProgress(ub);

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
    } catch (e) {
      console.warn('[book] status not saved', e);
      Alert.alert('Couldn’t move this book', 'Check your connection and try again.');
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
    } catch (e) {
      console.warn('[book] status not saved', e);
      Alert.alert('Couldn’t move this book', 'Check your connection and try again.');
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
  const blurb = plainText(book.description);

  const startSession = () => router.push(`/session/${ub.id}` as Href);

  // Read in the app, or import the EPUB first (system file picker → a copy on
  // this phone). Opens the reader straight after a successful import.
  const openReader = async () => {
    if (hasEbook) {
      router.push(`/reader/${ub.id}` as Href);
      return;
    }
    if (importing.current) return;
    importing.current = true;
    try {
      const e = await importEbook(ub.id);
      if (!e) return; // cancelled
      setHasEbook(true);
      router.push(`/reader/${ub.id}` as Href);
    } catch (err) {
      if (err instanceof FileTooLargeError) {
        Alert.alert('That file is too big to open', `Quire opens books up to ${MAX_BOOK_MB} MB on this phone.`);
      } else if (err instanceof NotAnEpubError) {
        Alert.alert('Quire can’t open that file', 'Pick a DRM-free EPUB or a PDF.');
      } else {
        console.warn('[book] EPUB import failed', err);
        Alert.alert('Couldn’t import that file', 'Please try again.');
      }
    } finally {
      importing.current = false;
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
    // Until the reader's id is known their own review can't be found, and the
    // upsert would write body: null over the words they posted.
    if (savingRating || !userId) return;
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

  // Plain facts as label / value rows. Length is editable (an edition's real
  // count, or where the story ends); an audiobook's length stays read-only.
  const details: DetailRow[] = [
    book.publishedYear ? { label: 'Published', value: String(book.publishedYear) } : null,
    format !== 'audiobook'
      ? { label: 'Length', value: length ?? 'Not set', onPress: () => setLengthOpen(true) }
      : length ? { label: 'Length', value: length } : null,
    { label: 'Format', value: formatLabel(format) },
    book.language ? { label: 'Language', value: languageLabel(book.language) } : null,
    book.publisher ? { label: 'Publisher', value: book.publisher } : null,
    book.isbn13 ? { label: 'ISBN', value: book.isbn13 } : null,
  ].filter(Boolean) as DetailRow[];

  // One line of facts under the author, instead of a row of tiles.
  const facts = [book.publishedYear ? String(book.publishedYear) : null, length, formatLabel(format)].filter(Boolean).join(' · ');

  const written = reviews.filter((r) => r.body?.trim());
  const shownReviews = showAllReviews ? written : written.slice(0, 3);
  const showProgress = (status === 'reading' || status === 'dnf') && prog.max > 0;
  const mainLabel = status === 'reading' ? 'Continue reading' : status === 'dnf' ? 'Pick it back up' : 'Start reading';

  // The overflow menu: the rare and the destructive, out of the reading path.
  const openMore = () => {
    Haptics.selectionAsync();
    Alert.alert(book.title, undefined, [
      ...(hasEbook ? [{ text: 'Time a session instead', onPress: startSession }] : []),
      { text: 'Remove from library…', style: 'destructive' as const, onPress: removeFromLibrary },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  return (
    <ScreenBackground>
      <ScrollView {...fabScroll}
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <RoundBtn icon="chevron-back" label="Back" onPress={() => router.navigate('/(tabs)/library' as Href)} t={t} />
          <View style={styles.topRight}>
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
            <RoundBtn icon="ellipsis-horizontal" label="More options" onPress={openMore} t={t} />
          </View>
        </View>

        {/* 1 — Which book. Cover beside the title, so you know what you're
            looking at before anything asks you to act. */}
        <Reveal index={0}>
          <View style={styles.hero}>
            <View style={styles.coverShadow}>
              <BookCover url={book.coverUrl} title={book.title} format={format} showFormatBadge width={HERO_COVER} />
            </View>
            <View style={styles.heroText}>
              {ub.seriesName ? (
                <Text style={[styles.series, { color: t.textSec }]} numberOfLines={1}>
                  {ub.seriesName.toUpperCase()}{ub.seriesNumber ? ` · BOOK ${ub.seriesNumber}` : ''}
                </Text>
              ) : null}
              <Text style={[styles.title, { color: t.text }]} numberOfLines={4} accessibilityRole="header">{book.title}</Text>
              {book.subtitle ? (
                <Text style={[styles.subtitle, { color: t.textSec }]} numberOfLines={2}>{book.subtitle}</Text>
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
                  <Text style={[styles.author, { color: t.accentText }]} numberOfLines={2}>{book.authors.join(', ')}</Text>
                  <Ionicons name="chevron-forward" size={13} color={t.accentText} />
                </Pressable>
              ) : null}
              {facts ? <Text style={[styles.facts, { color: t.textSec }]} numberOfLines={2}>{facts}</Text> : null}
              {ratingCount > 0 ? (
                <Pressable
                  onPress={() => scrollRef.current?.scrollTo({ y: Math.max(0, reviewsY.current - 12), animated: !reduce })}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Rated ${ratingAvg.toFixed(1)} by ${ratingCount} readers. Go to reviews`}
                  style={({ pressed }) => [styles.ratingLink, pressed && { opacity: 0.6 }]}
                >
                  <AppIcon name="star" tint="gold" size={14} />
                  <Text style={[styles.ratingLinkText, { color: t.text }]}>{ratingAvg.toFixed(1)}</Text>
                  <Text style={[styles.ratingLinkCount, { color: t.textSec }]}>· {ratingCount} {ratingCount === 1 ? 'review' : 'reviews'}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </Reveal>

        {book.genres.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
            {book.genres.map((g, i) => {
              const { bg, fg } = genreChip(i, t.mode);
              return (
                <View key={g} style={[styles.chip, { backgroundColor: bg }]}>
                  <Text style={[styles.chipText, { color: fg }]}>{g}</Text>
                </View>
              );
            })}
          </ScrollView>
        ) : null}

        {/* 2 — Your copy: where it sits on your shelf, where you are in it, and
            the one thing to do next. */}
        <Reveal index={1}>
          <Card>
            <View style={styles.copyHead}>
              <Pressable
                onPress={() => { Haptics.selectionAsync(); setStatusOpen(true); }}
                disabled={!!savingStatus}
                accessibilityRole="button"
                accessibilityLabel={`Shelf: ${STATUS_LABEL[status]}. Change`}
                style={({ pressed }) => [styles.statusBtn, { borderColor: t.border, backgroundColor: t.bgTer }, pressed && { opacity: 0.7 }]}
              >
                {savingStatus ? (
                  <ActivityIndicator size="small" color={t.accentText} />
                ) : (
                  <Text style={[styles.statusBtnText, { color: t.text }]}>{STATUS_LABEL[status]}</Text>
                )}
                <Ionicons name="chevron-down" size={15} color={t.textSec} />
              </Pressable>
              {status === 'finished' ? (
                <Pressable
                  onPress={() => setDatePickerOpen(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Finished ${ub.finishedAt ? monthYearLabel(ub.finishedAt) : ''}. Edit finish date`}
                  style={({ pressed }) => [styles.finishedDate, pressed && { opacity: 0.6 }]}
                >
                  <Text style={[styles.finishedDateText, { color: t.textSec }]}>
                    {ub.finishedAt ? monthYearLabel(ub.finishedAt) : 'Add date'}
                  </Text>
                  <Ionicons name="pencil" size={12} color={t.textTer} />
                </Pressable>
              ) : hasEbook ? (
                <View style={styles.inQuire}>
                  <Ionicons name="tablet-portrait-outline" size={13} color={t.accentText} />
                  <Text style={[styles.inQuireText, { color: t.accentText }]}>IN QUIRE</Text>
                </View>
              ) : null}
            </View>

            {showProgress ? (
              <View style={styles.progressBlock}>
                <ProgressBar value={prog.pct} max={1} height={8} animateOnMount={false} />
                <View style={styles.progressRow}>
                  <Text style={[styles.progressText, { color: t.textSec }]}>
                    {prog.isAudio
                      ? `${Math.round(prog.value)} of ${Math.round(prog.max)} min`
                      : `Page ${prog.value} of ${prog.max}`}
                  </Text>
                  <Text style={[styles.progressPct, { color: t.text }]}>{Math.round(prog.pct * 100)}%</Text>
                </View>
              </View>
            ) : null}

            {status === 'finished' ? (
              // Finished: the story of how it was read is the thing to do here.
              <PressBlock
                onPress={() => router.push(`/book-report?userBookId=${encodeURIComponent(ub.id)}` as Href)}
                accessibilityLabel="See the reading report for this book"
                style={[styles.secondaryBlock, { backgroundColor: t.bgSec, borderColor: t.border }]}
              >
                <AppIcon name="bar-chart" tint="accent" size={18} />
                <Text style={[styles.secondaryBlockText, { color: t.text }]}>SEE YOUR READING REPORT</Text>
              </PressBlock>
            ) : (
              // With the EPUB in Quire, reading means opening it; the timer for a
              // paper copy stays one tap away in the … menu and the row below.
              <CTAButton label={mainLabel} icon={hasEbook ? 'book' : 'play'} onPress={hasEbook ? openReader : startSession} />
            )}

            {format !== 'audiobook' ? (
              hasEbook ? (
                status === 'finished' ? (
                  <QuietRow icon="book-outline" label="Open it in the reader" onPress={openReader} t={t} />
                ) : (
                  <QuietRow icon="timer-outline" label="Reading a paper copy? Time a session" onPress={startSession} t={t} />
                )
              ) : (
                <QuietRow
                  icon="document-text-outline"
                  label="Read it here: import an EPUB or PDF"
                  sub="DRM-free files only. Kindle and Apple Books purchases can’t be opened."
                  onPress={openReader}
                  t={t}
                />
              )
            ) : null}
          </Card>
        </Reveal>

        {/* On the Wishlist (wanted, not owned): where to get a copy. */}
        {status === 'want' && !hasEbook ? (
          <GetThisBook title={book.title} authors={book.authors} isbn13={book.isbn13} />
        ) : null}

        {/* 3 — Your rating. Quick and words-optional; the review is one link. */}
        <Reveal index={2}>
          <View style={styles.rateBlock}>
            <Text style={[styles.sectionLabel, { color: t.textSec }]}>YOUR RATING</Text>
            <StarRating value={myRating} onChange={rateBook} allowHalf size={32} />
            <View style={styles.rateFoot}>
              <Text style={[styles.rateHint, { color: myRating > 0 ? t.text : t.textTer }]}>
                {savingRating ? 'Saving…' : myRating > 0 ? `${formatStars(myRating)} · ${ratingLabel(myRating)}` : 'Tap a star to rate'}
              </Text>
              <Pressable
                onPress={writeReview}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={myReview?.body ? 'Edit your written review' : 'Write a review'}
                style={({ pressed }) => [styles.reviewLink, pressed && { opacity: 0.6 }]}
              >
                <Ionicons name="create-outline" size={15} color={t.accentText} />
                <Text style={[styles.reviewLinkText, { color: t.accentText }]}>{myReview?.body ? 'Edit review' : 'Write a review'}</Text>
              </Pressable>
            </View>
          </View>
        </Reveal>

        {/* A 1★ or 5★ is a strong opinion, and the seconds right after giving it are
            the only ones where someone wants to explain it. */}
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

        {/* Loved it: more by the same author on a high rating. */}
        {myRating >= 4.5 && book.authors[0] && !ratingPrompt ? (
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
        ) : null}

        {/* 4 — About */}
        <View style={styles.section}>
          <SectionHeader title="About this book" />
          {blurb ? (
            <View style={styles.blurbBlock}>
              <Text style={[styles.body, { color: t.text }]} numberOfLines={descExpanded ? undefined : 5}>{blurb}</Text>
              {blurb.length > 220 ? (
                <Pressable onPress={() => setDescExpanded((v) => !v)} hitSlop={6} accessibilityRole="button">
                  <Text style={[styles.moreLink, { color: t.accentText }]}>{descExpanded ? 'Show less' : 'Show more'}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <DetailRows rows={details} t={t} />
        </View>

        {/* 5 — Reviews */}
        <View style={styles.section} onLayout={(e) => { reviewsY.current = e.nativeEvent.layout.y; }}>
          <SectionHeader title="Reviews" />
          {ratingCount > 0 ? (
            <View style={styles.ratingSummary}>
              <Text style={[styles.ratingBig, { color: t.text }]}>{ratingAvg.toFixed(1)}</Text>
              <View style={styles.ratingSummaryInfo}>
                <StarRating value={ratingAvg} size={16} />
                <Text style={[styles.ratingCount, { color: t.textSec }]}>
                  {ratingCount} {ratingCount === 1 ? 'rating' : 'ratings'} · {written.length} written
                </Text>
              </View>
            </View>
          ) : (
            <Text style={[styles.noReviews, { color: t.textSec }]}>No reviews yet. Rate it above to be the first.</Text>
          )}

          {shownReviews.map((r) => (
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

          {written.length > shownReviews.length ? (
            <Pressable
              onPress={() => setShowAllReviews(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.showAll, { borderColor: t.border }, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.showAllText, { color: t.text }]}>Show all {written.length} reviews</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>

      <StatusSheet
        visible={statusOpen}
        current={status}
        onClose={() => setStatusOpen(false)}
        onPick={(s) => {
          setStatusOpen(false);
          setStatus(s);
        }}
        t={t}
      />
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

const HERO_COVER = 118;

// "Mon YYYY" for the finish date (e.g. "Mar 2026").
function monthYearLabel(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

// ── Module-level pieces (stable identity → no remount/replay on re-render) ──

// Layout-shaped placeholder: cover beside the title, then the copy card.
function BookDetailSkeleton({ topInset }: { topInset: number }) {
  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: topInset, paddingBottom: 36 }]}
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
    >
      <View style={styles.topBar}>
        <Skeleton width={42} height={42} radius={14} />
        <Skeleton width={92} height={42} radius={14} />
      </View>
      <View style={styles.hero}>
        <Skeleton width={HERO_COVER} height={HERO_COVER / 0.66} radius={10} />
        <View style={[styles.heroText, styles.skelText]}>
          <Skeleton width="90%" height={24} />
          <Skeleton width="60%" height={24} />
          <Skeleton width="50%" height={15} />
          <Skeleton width="70%" height={13} />
        </View>
      </View>
      <Skeleton width="100%" height={170} radius={20} />
      <Skeleton width="100%" height={90} radius={14} />
    </ScrollView>
  );
}

// Every shelf status, with what it means, so the choice is clear without
// knowing Quire's vocabulary (Wishlist vs To be read is the one people trip on).
const STATUS_HELP: Record<ReadingStatus, string> = {
  want: 'You want it, but don’t own it yet',
  tbr: 'You own it and haven’t started',
  reading: 'You’re reading it now',
  finished: 'Asks when you finished, for your stats',
  dnf: 'You’ve set it aside',
};

function StatusSheet({ visible, current, onClose, onPick, t }: {
  visible: boolean;
  current: ReadingStatus;
  onClose: () => void;
  onPick: (s: ReadingStatus) => void;
  t: ReturnType<typeof useTheme>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.sheetScrim, { backgroundColor: t.scrim }]}>
        {/* The scrim is a SIBLING of the sheet, so VoiceOver can reach every option. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: t.bg, borderColor: t.border, paddingBottom: insets.bottom + 14 }]}>
          <Text style={[styles.sheetTitle, { color: t.text }]}>Move to</Text>
          {STATUSES.map((s) => {
            const on = s.key === current;
            return (
              <Pressable
                key={s.key}
                onPress={() => onPick(s.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [styles.sheetRow, { borderTopColor: t.border }, pressed && { backgroundColor: t.bgTer }]}
              >
                <View style={styles.sheetRowText}>
                  <Text style={[styles.sheetRowLabel, { color: on ? t.accentText : t.text }]}>{STATUS_LABEL[s.key]}</Text>
                  <Text style={[styles.sheetRowHelp, { color: t.textSec }]}>{STATUS_HELP[s.key]}</Text>
                </View>
                {on ? <Ionicons name="checkmark" size={20} color={t.accentText} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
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

/** A quiet second option inside the copy card: icon, one line, a chevron. */
function QuietRow({ icon, label, sub, onPress, t }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  sub?: string;
  onPress: () => void;
  t: ReturnType<typeof useTheme>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.quietRow, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={18} color={t.accentText} />
      <View style={styles.quietText}>
        <Text style={[styles.quietLabel, { color: t.text }]}>{label}</Text>
        {sub ? <Text style={[styles.quietSub, { color: t.textTer }]}>{sub}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={t.textTer} />
    </Pressable>
  );
}

type DetailRow = { label: string; value: string; onPress?: () => void };

/** Label / value rows in one quiet panel. An editable row carries a pencil. */
function DetailRows({ rows, t }: { rows: DetailRow[]; t: ReturnType<typeof useTheme> }) {
  return (
    <View style={[styles.details, { backgroundColor: t.bgSec, borderColor: t.border }]}>
      {rows.map((r, i) => (
        <Pressable
          key={r.label}
          onPress={r.onPress}
          disabled={!r.onPress}
          accessible
          accessibilityRole={r.onPress ? 'button' : 'text'}
          accessibilityLabel={`${r.label}: ${r.value}${r.onPress ? '. Edit' : ''}`}
          style={({ pressed }) => [
            styles.detailRow,
            i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
            pressed && r.onPress ? { backgroundColor: t.bgTer } : null,
          ]}
        >
          <Text style={[styles.detailLabel, { color: t.textSec }]}>{r.label.toUpperCase()}</Text>
          <Text style={[styles.detailValue, { color: t.text }]} numberOfLines={1}>{r.value}</Text>
          {r.onPress ? <Ionicons name="pencil" size={13} color={t.textTer} /> : null}
        </Pressable>
      ))}
    </View>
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
  reviewIcon: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  reviewIconGap: { marginLeft: 6 },
  // 20 between the page's blocks; sections keep their own tighter rhythm inside.
  content: { paddingHorizontal: 18, gap: 20 },
  errorTopBar: { paddingHorizontal: 18 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Same footprint as ScreenHeader's button; RoundBtn keeps its own press-scale.
  roundBtn: { width: HEADER_BUTTON, height: HEADER_BUTTON, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },

  hero: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginTop: 4 },
  coverShadow: { borderRadius: RADIUS.sm, boxShadow: `4px 4px 0px ${INK}` },
  heroText: { flex: 1, minWidth: 0, gap: 6, paddingTop: 2 },
  skelText: { gap: 10 },
  series: { fontFamily: FONTS.monoBold, fontSize: 10.5, letterSpacing: 1 },
  title: { fontFamily: FONTS.serifBold, fontSize: 25, lineHeight: 29 },
  subtitle: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 19 },
  authorLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', marginTop: 2 },
  author: { fontFamily: FONTS.uiSemiBold, fontSize: 15 },
  facts: { fontFamily: FONTS.mono, fontSize: 12, letterSpacing: 0.2 },
  ratingLink: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 2, minHeight: 28 },
  ratingLinkText: { fontFamily: FONTS.monoBold, fontSize: 13, fontVariant: ['tabular-nums'] },
  ratingLinkCount: { fontFamily: FONTS.mono, fontSize: 12 },

  chipScroll: { marginHorizontal: -18, marginTop: -6 },
  chipRow: { paddingHorizontal: 18, gap: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 13, borderRadius: RADIUS.md },
  chipText: { fontFamily: FONTS.uiSemiBold, fontSize: 13, ...NO_FONT_PAD },

  copyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 },
  statusBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 12,
    borderRadius: RADIUS.full, borderWidth: BORDER_WIDTH,
  },
  statusBtnText: { fontFamily: FONTS.uiBold, fontSize: 14 },
  finishedDate: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38 },
  finishedDateText: { fontFamily: FONTS.mono, fontSize: 12.5 },
  inQuire: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inQuireText: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },

  progressBlock: { gap: 8, marginBottom: 16 },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  progressText: { fontFamily: FONTS.mono, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  progressPct: { fontFamily: FONTS.monoBold, fontSize: 13, fontVariant: ['tabular-nums'] },

  ctaWrap: { position: 'relative' },
  cta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 54,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK, borderColor: INK, backgroundColor: PALETTE.accent,
  },
  ctaText: { fontFamily: FONTS.uiBold, fontSize: 16, letterSpacing: 1, color: PALETTE.onAccent, ...NO_FONT_PAD },
  secondaryBlock: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, minHeight: 52,
    borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH_THICK,
  },
  secondaryBlockText: { fontFamily: FONTS.uiBold, fontSize: 14, letterSpacing: 1, ...NO_FONT_PAD },
  quietRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, marginTop: 10, marginBottom: -4 },
  quietText: { flex: 1, gap: 2 },
  quietLabel: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },
  quietSub: { fontFamily: FONTS.uiRegular, fontSize: 12, lineHeight: 16 },

  sectionLabel: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 1 },
  rateBlock: { alignItems: 'center', gap: 10 },
  rateFoot: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 4 },
  rateHint: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  reviewLink: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36 },
  reviewLinkText: { fontFamily: FONTS.uiBold, fontSize: 14 },

  // The rounded fill lives on the wrapper (it's what animates); the row inside
  // only carries layout.
  bannerWrap: { borderRadius: RADIUS.md, overflow: 'hidden' },
  authorBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 14 },
  authorBannerText: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13.5 },
  promptRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14 },
  promptCopy: { flex: 1, gap: 2 },
  promptTitle: { fontFamily: FONTS.uiBold, fontSize: 14 },
  promptBody: { fontFamily: FONTS.uiRegular, fontSize: 12.5, lineHeight: 17 },

  section: { gap: 12 },
  blurbBlock: { gap: 6 },
  body: { fontFamily: FONTS.uiRegular, fontSize: 15, lineHeight: 23 },
  moreLink: { fontFamily: FONTS.uiSemiBold, fontSize: 13.5 },
  details: { borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingHorizontal: 14 },
  detailLabel: { width: 92, fontFamily: FONTS.monoBold, fontSize: 10.5, letterSpacing: 1 },
  detailValue: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 14.5 },

  ratingSummary: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ratingBig: { fontFamily: FONTS.monoBold, fontSize: 40, fontVariant: ['tabular-nums'] },
  ratingSummaryInfo: { gap: 4 },
  ratingCount: { fontFamily: FONTS.mono, fontSize: 12.5 },
  noReviews: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  reviewRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, gap: 8 },
  reviewMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reviewName: { flex: 1, fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  reviewDate: { fontFamily: FONTS.uiRegular, fontSize: 12 },
  reviewBody: { fontFamily: FONTS.uiRegular, fontSize: 14, lineHeight: 20 },
  spoiler: { fontFamily: FONTS.uiSemiBold, fontSize: 13 },
  showAll: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: RADIUS.md, borderWidth: 1 },
  showAllText: { fontFamily: FONTS.uiSemiBold, fontSize: 14 },

  sheetScrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, borderWidth: BORDER_WIDTH, borderBottomWidth: 0, paddingTop: 18 },
  sheetTitle: { fontFamily: FONTS.serifBold, fontSize: 22, paddingHorizontal: 20, marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  sheetRowText: { flex: 1, gap: 2 },
  sheetRowLabel: { fontFamily: FONTS.uiBold, fontSize: 16 },
  sheetRowHelp: { fontFamily: FONTS.uiRegular, fontSize: 13 },
});
