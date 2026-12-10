import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { EASE } from '@/theme/motion';
import { setActiveBookHint } from '@/components/navigation/SessionFab';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/theme/layout';
import { useFabScroll } from '@/components/navigation/fabDock';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon, type IconTint } from '@/components/shared/AppIcon';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, PALETTE, BORDER_WIDTH, BORDER_WIDTH_THICK, SHADOW, NO_FONT_PAD, RADIUS } from '@/theme/tokens';
import { useApi } from '@/services/ApiContext';
import { HomeData, StatsData, UserBook } from '@/services/types';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { FirstTimeTip } from '@/components/tour/FirstTimeTip';
import { PressBlock } from '@/components/shared/PressBlock';
import { Card } from '@/components/shared/Card';
import { BookCover } from '@/components/shared/BookCover';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { LevelNameBadge } from '@/components/shared/LevelNameBadge';
import { JarButton } from '@/components/jar/JarButton';
import { getSeenFireflies } from '@/lib/jarSeen';
import { StreakHero } from '@/components/home/StreakHero';
import { Skeleton } from '@/components/shared/Skeleton';
import { ErrorState } from '@/components/shared/ErrorState';
import { RefreshingOverlay, HIDDEN_SPINNER } from '@/components/shared/RefreshingOverlay';
import { SectionHeader } from '@/components/shared/SectionHeader';
import { SessionRow } from '@/components/session/SessionRow';
import { ChallengeCard, ChallengeCardProps } from '@/components/home/ChallengeCard';
import { localDateString } from '@/stores/sessionStore';
import { drainQueue } from '@/lib/sessionQueue';
import { offerUnfinishedRead } from '@/lib/reader/readRecovery';
import { onIncomingEpub, takeIncomingEpub } from '@/lib/reader/incomingFile';
import { takeBreakOverlay, takeStreakCelebration } from '@/lib/streakCelebration';
import { takeLevelCelebration } from '@/lib/levelCelebration';
import { setPendingBadges, takeBadgeCelebrations } from '@/lib/badgeCelebration';
import { shouldOfferTour } from '@/lib/tour';
import { useTour } from '@/components/tour/TourProvider';

/** How long the shelf + lifetime stats stay good for across a tab return. */
const SHELF_FRESH_MS = 30_000;

export default function Home() {
  const t = useTheme();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const reduce = useReducedMotion();
  const fabScroll = useFabScroll();
  const { offer: offerTour } = useTour();

  const [data, setData] = useState<HomeData | null>(null);
  const [shelf, setShelf] = useState<UserBook[] | null>(null);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Re-read on every focus so returning from the jar clears the badge.
  const [seenFireflies, setSeenFireflies] = useState(Number.MAX_SAFE_INTEGER);
  // Home is the most-returned-to screen in the app, and it was refiring its whole
  // payload on every single focus. getHomeData still runs every time — it carries the
  // streak, the at-risk flag and the milestone the celebration keys off, and must
  // never be stale. The shelf and lifetime stats change far more slowly, so they get
  // a short freshness window. Pull-to-refresh (which bumps `nonce`) always bypasses it.
  const shelfLoadedAt = useRef(0);
  const lastNonce = useRef(-1);

  // An EPUB opened in Quire from another app (app/+native-intent.tsx parks it).
  // Home only exists for a signed-in, onboarded reader, which adding a book needs.
  useEffect(() => {
    const claim = () => {
      const uri = takeIncomingEpub();
      if (uri) router.push(`/(modals)/import-epub?file=${encodeURIComponent(uri)}` as Href);
    };
    claim();
    return onIncomingEpub(claim);
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setError(false);
      // What the jar was last opened at — the difference against the live
      // balance is what makes the header jar shake.
      getSeenFireflies().then((n) => alive && setSeenFireflies(n));
      // Flush any sessions captured offline; if some synced, reload so the
      // streak / XP / stats reflect them. (No-op + terminates when the queue is empty.)
      drainQueue(api).then((synced) => {
        if (alive && synced > 0) setNonce((n) => n + 1);
      });
      // A read the in-app reader was tracking when the app got killed.
      offerUnfinishedRead(api, (href) => router.push(href), () => setNonce((n) => n + 1));
      const forced = lastNonce.current !== nonce;
      lastNonce.current = nonce;
      const shelfFresh = !forced && Date.now() - shelfLoadedAt.current < SHELF_FRESH_MS;

      Promise.all([
        api.getHomeData(),
        shelfFresh ? Promise.resolve(null) : api.getUserBooks(),
        shelfFresh ? Promise.resolve(null) : api.getStats(),
      ])
        .then(([h, s, st]) => {
          if (!alive) return;
          setData(h);
          setActiveBookHint(h.activeBook?.id ?? null);
          if (s) setShelf(s);
          if (st) setStats(st);
          if (s && st) shelfLoadedAt.current = Date.now();
          // Streak milestones are celebrated HERE, on the way back to Home, rather
          // than as one more screen in the finish flow. Driven off the streak count
          // (not a session result) so it fires however the day was logged — a live
          // session, the read-today check-in, or an offline session syncing later —
          // and claimed from storage so it shows once, not on every focus.
          // A break and a milestone can't both be true — a streak that just broke is
          // 0 — so these two are naturally exclusive and don't need arbitrating.
          const broken = h.streak.brokenStreak;
          if (broken) {
            // The cron breaks streaks at 00:00 local with the app closed, so this is
            // the first moment we can tell them. Claimed per break timestamp: dismiss
            // it and it stays dismissed, but a LATER break still gets its own overlay.
            takeBreakOverlay(broken.brokenAt).then((show) => {
              if (!alive || !show) return;
              router.push({
                pathname: '/(modals)/streak-broken',
                params: {
                  days: String(broken.value),
                  restoresLeft: String(h.streak.restoresLeft),
                },
              } as unknown as Href);
            });
          } else {
            takeStreakCelebration(h.streak.currentStreak).then((celebrate) => {
              if (!alive) return;
              if (celebrate) {
                router.push({
                  pathname: '/(modals)/streak-unlocked',
                  params: {
                    day: String(celebrate),
                    pages: String(st?.lifetimePages ?? ''),
                    books: String(st?.booksFinished ?? ''),
                  },
                } as unknown as Href);
                // A level-up from the same session waits its turn: closing the
                // streak overlay refocuses Home, and this effect claims it then.
                return;
              }
              // Catches every level-up session-complete never saw: the read-today
              // check-in, an offline session syncing, a failed follow-up read.
              takeLevelCelebration(h.user.level).then((from) => {
                if (!alive) return;
                if (from !== null) {
                  router.push({
                    pathname: '/(modals)/level-up',
                    params: { level: String(h.user.level), from: String(from), name: h.user.levelName },
                  } as unknown as Href);
                  return; // badges wait for the next focus, after this closes
                }
                // Badges come with the stats, which are cached for 30s; when they
                // were not refetched this focus, the next one picks the badges up.
                if (!st) return;
                takeBadgeCelebrations(st.badges).then((fresh) => {
                  if (!alive || fresh.length === 0) return;
                  setPendingBadges(fresh);
                  router.push('/(modals)/badge-unlocked' as Href);
                });
              });
            });
          }
          // The tour offer is the quietest thing that can appear here, so it waits
          // for everything louder. A reader whose streak just broke, or who just
          // hit a milestone, gets that moment instead — and still gets offered the
          // tour on their next visit, since the flag is only set on answer.
          if (!broken) {
            shouldOfferTour().then((yes) => {
              if (alive && yes) offerTour();
            });
          }
        })
        .catch(() => alive && setError(true))
        .finally(() => setRefreshing(false));
      return () => {
        alive = false;
      };
    }, [api, nonce, router, offerTour])
  );

  // Pull-to-refresh: re-run the whole load (which also drains the offline queue).
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setNonce((n) => n + 1);
  }, []);

  if (error && (!data || !shelf || !stats)) {
    return (
      <ScreenBackground>
        <ErrorState onRetry={() => setNonce((n) => n + 1)} />
      </ScreenBackground>
    );
  }

  if (!data || !shelf || !stats) {
    return (
      <ScreenBackground>
        <HomeSkeleton topInset={insets.top + 10} />
      </ScreenBackground>
    );
  }

  const tbrBooks = shelf.filter((b) => b.status === 'tbr');
  const booksFinished = stats.booksFinished;
  const goalPct = data.goal ? Math.min(1, booksFinished / data.goal.goalBooks) : 0;
  const initials = (data.user.displayName ?? 'R').trim().charAt(0).toUpperCase();
  // Daily check-in: every local-date with a session (heatmapDays covers all read
  // days; recentSessions is only the last 7 sessions, so multi-session days there
  // drop earlier read days off the week strip).
  const readDates = new Set(stats.heatmapDays.map((d) => d.date));
  const readToday = readDates.has(localDateString());
  const startActive = () =>
    data.activeBook ? router.push(`/session/${data.activeBook.id}` as Href) : router.push('/(tabs)/library' as Href);

  // Recent sessions preview: last few sessions with their book (resolved from the shelf).
  const bookByUserBookId = new Map(shelf.map((b) => [b.id, b]));
  const recentSessions = data.recentSessions.slice(0, 3);

  // Challenges — surfaced from real gamification state, most urgent first.
  const challenges: ChallengeCardProps[] = [];
  // A restorable break outranks everything: the offer expires in 48h and the
  // overlay is dismissible, so this card is the second (and last) chance to take it.
  const broken = data.streak.brokenStreak;
  if (broken && data.streak.restoresLeft > 0) {
    const hoursLeft = Math.max(0, Math.ceil((new Date(broken.expiresAt).getTime() - Date.now()) / 3600000));
    challenges.push({
      tone: 'ember',
      icon: 'flame',
      kicker: 'Streak ended',
      title: `Restore your ${broken.value}-day streak`,
      footer: `${hoursLeft}h left · ${data.streak.restoresLeft} ${data.streak.restoresLeft === 1 ? 'restore' : 'restores'} remaining`,
      onPress: () =>
        router.push({
          pathname: '/(modals)/streak-broken',
          params: { days: String(broken.value), restoresLeft: String(data.streak.restoresLeft) },
        } as unknown as Href),
    });
  }
  // No "extend your N-day streak" card: the hero and the week strip already say
  // it, and a third copy of the streak made the screen nag instead of inform.
  if (data.almostThere) {
    challenges.push({
      tone: 'lilac',
      icon: 'ribbon',
      kicker: 'Milestone',
      title: data.almostThere.label,
      progress: data.almostThere.progress,
      footer: data.almostThere.daysRemaining ? `${data.almostThere.daysRemaining} days to go` : 'Almost there',
      onPress: startActive,
    });
  }
  if (data.goal) {
    challenges.push({
      tone: 'gold',
      icon: 'flag',
      kicker: `${data.goal.year} goal`,
      title: `${booksFinished} of ${data.goal.goalBooks} books read`,
      progress: goalPct,
      footer: `${Math.round(goalPct * 100)}% of the way there`,
      onPress: () => router.push('/(modals)/goal-edit' as Href),
    });
  }

  return (
    <ScreenBackground>
      <FirstTimeTip id="whats-new-1-1" delay={1500} />
      {/* One 200ms fade, not a nine-block stagger: Home is the most-opened screen,
          and START READING shouldn't wait for decoration. */}
      <Animated.View style={styles.fill} entering={reduce ? undefined : FadeIn.duration(200).easing(EASE.out)}>
      <ScrollView {...fabScroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 10, paddingBottom: tabSpace }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} {...HIDDEN_SPINNER} />
        }
      >
        {/* Header */}
        <View>
          <View style={styles.header}>
            <Pressable
              onPress={() => router.push('/(tabs)/profile' as Href)}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              style={[styles.avatar, { backgroundColor: t.accentMuted, borderColor: t.accent }]}
            >
              {data.user.avatarUrl ? (
                <Image source={{ uri: data.user.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
              ) : (
                <Text style={[styles.avatarText, { color: t.accentText }]}>{initials}</Text>
              )}
            </Pressable>
            <View style={styles.headerText}>
              <Text style={[styles.greeting, { color: t.textSec }]}>{timeGreeting()}</Text>
              {/* At 33pt the row (avatar + name + jar + settings) truncated a ten-letter
                  name at 375pt — "Alex Rea…". Shrink to 75% before truncating. */}
              <Text
                style={[styles.name, { color: t.text }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {data.user.displayName ?? 'Reader'}
              </Text>
            </View>
            <JarButton
              balance={data.user.fireflies ?? 0}
              unseen={Math.max(0, (data.user.fireflies ?? 0) - seenFireflies)}
              onPress={() => router.push('/jar' as Href)}
            />
            <Pressable
              onPress={() => router.push('/(tabs)/profile/settings' as Href)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              style={[styles.iconBtn, { backgroundColor: t.bgSec, borderColor: t.border }]}
            >
              <Ionicons name="settings-outline" size={20} color={t.text} />
            </Pressable>
          </View>
        </View>

        {/* 1 — The streak: painting, count, this week and the log button in one card.
            (The week + "I read today" used to be a separate card further down.) */}
        <View>
          <StreakHero
            currentStreak={data.streak.currentStreak}
            isAtRisk={data.streak.isAtRisk}
            hasEverRead={!!data.streak.lastReadLocalDate}
            almostThere={!!data.almostThere}
            readToday={readToday}
            onPress={() => router.push('/(tabs)/stats' as Href)}
            readDates={readDates}
            streak={data.streak}
            onLog={() => router.push('/(modals)/read-today' as Href)}
          />
        </View>

        {/* 2 — Continue reading: the screen's primary action, kept above the fold */}
        <View>
          {data.activeBook ? (
            <Card padded>
              <Text style={[styles.kicker, { color: t.textSec }]}>CONTINUE READING</Text>
              <Pressable
                onPress={() => router.push(`/(tabs)/library/${data.activeBook!.id}` as Href)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${data.activeBook.book.title}`}
                style={({ pressed }) => [styles.bookRow, pressed && styles.pressed]}
              >
                <BookCover
                  url={data.activeBook.book.coverUrl}
                  title={data.activeBook.book.title}
                  format={data.activeBook.format}
                  showFormatBadge
                  width={62}
                />
                <View style={styles.bookInfo}>
                  <Text style={[styles.bookTitle, { color: t.text }]} numberOfLines={2}>
                    {data.activeBook.book.title}
                  </Text>
                  <Text style={[styles.bookAuthor, { color: t.textSec }]} numberOfLines={1}>
                    {data.activeBook.book.authors.join(', ')}
                  </Text>
                  <View style={styles.bookProgress}>
                    <ProgressBar animateOnMount={false}
                      value={data.activeBook.currentPage}
                      max={(data.activeBook.pageCountOverride ?? data.activeBook.book.pageCount) ?? 1}
                      height={6}
                    />
                    <Text style={[styles.pageText, { color: t.textTer }]}>
                      page {data.activeBook.currentPage}
                      {(data.activeBook.pageCountOverride ?? data.activeBook.book.pageCount) ? ` of ${(data.activeBook.pageCountOverride ?? data.activeBook.book.pageCount)}` : ''}
                    </Text>
                  </View>
                </View>
                {/* The row opens the book; START READING below opens the timer. */}
                <Ionicons name="chevron-forward" size={18} color={t.textTer} style={styles.bookChev} />
              </Pressable>
              <StartButton onPress={() => router.push(`/session/${data.activeBook!.id}` as Href)} />
            </Card>
          ) : (
            // Nothing marked Reading. One compact row in the same shape as the
            // Continue-reading card, so the screen keeps its rhythm. It was a
            // 250pt block with a second fox (the banner already has one) and an
            // "Add a book" button, the wrong ask for someone with a full shelf:
            // the usual case is books waiting, none started.
            <Card padded>
              <Pressable
                onPress={() =>
                  router.push(
                    (tbrBooks.length
                      ? '/(tabs)/library?status=tbr'
                      : shelf.length
                      ? '/(tabs)/library'
                      : '/(modals)/add-book') as Href,
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={
                  tbrBooks.length
                    ? `Pick your next read. ${tbrBooks.length} on your To be read shelf`
                    : shelf.length ? 'Pick your next read from your library' : 'Add your first book'
                }
                style={({ pressed }) => [styles.bookRow, pressed && { opacity: 0.7 }]}
              >
                <View style={[styles.emptyCover, { borderColor: t.textTer }]}>
                  <Ionicons name="add" size={22} color={t.textSec} />
                </View>
                <View style={styles.bookInfo}>
                  <Text style={[styles.kicker, styles.kickerTight, { color: t.textSec }]}>NOTHING IN PROGRESS</Text>
                  <Text style={[styles.emptyTitle, { color: t.text }]}>
                    {shelf.length ? 'Pick your next read' : 'Add your first book'}
                  </Text>
                  <Text style={[styles.emptyText, { color: t.textSec }]} numberOfLines={2}>
                    {tbrBooks.length
                      ? `${tbrBooks.length} ${tbrBooks.length === 1 ? 'book' : 'books'} waiting on your To be read shelf`
                      : shelf.length
                      ? 'Choose one from your library to start a session'
                      : 'Search, scan a barcode, or import an EPUB'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.textTer} style={styles.bookChev} />
              </Pressable>
            </Card>
          )}
        </View>

        {/* 4 — Reading stats (tinted blocks; almost-there lives in the hero + challenges) */}
        <View>
          <View style={styles.section}>
            <SectionHeader
              title="Your reading"
              actionLabel="All stats"
              onAction={() => router.push('/(tabs)/stats' as Href)}
            />
            {/* Level and lifetime totals in ONE compact card (2026-12-01). They were
                three tall tinted tiles plus a separate level card: two blocks of
                Home spent on what the Stats tab already shows in full. */}
            <Card padded style={styles.readingCard}>
              <View style={styles.levelCard}>
                <LevelNameBadge levelName={data.user.levelName} context="home" />
                <View style={styles.xpWrap}>
                  <ProgressBar animateOnMount={false}
                    value={data.user.totalXp - data.prevLevelXp}
                    max={Math.max(1, data.xpToNextLevel - data.prevLevelXp)}
                    // Thicker than the book's 6dp bar so the two don't read as a pair.
                    height={10}
                    accent={PALETTE.gold}
                  />
                  <Text style={[styles.xpText, { color: t.textSec }]}>
                    {data.user.totalXp.toLocaleString()} XP · Level {data.user.level}
                  </Text>
                </View>
              </View>
              <View style={[styles.totals, { borderTopColor: t.bgTer }]}>
                <Total value={stats.lifetimePages.toLocaleString()} label="PAGES" t={t} />
                <Total value={`${stats.lifetimeHours}h`} label="READ" t={t} divider />
                <Total value={`${stats.booksFinished}`} label="BOOKS" t={t} divider />
              </View>
            </Card>
          </View>
        </View>

        {/* 6 — Up next (TBR) */}
        <View>
          <View style={styles.section}>
            <SectionHeader
              title="Up next"
              actionLabel={tbrBooks.length > 0 ? 'See all' : undefined}
              onAction={tbrBooks.length > 0 ? () => router.navigate('/(tabs)/library?status=tbr' as Href) : undefined}
            />
            <Carousel>
              {tbrBooks.map((b) => (
                <Pressable
                  key={b.id}
                  onPress={() => router.push(`/(tabs)/library/${b.id}` as Href)}
                  accessibilityRole="button"
                  accessibilityLabel={b.book.title}
                  style={({ pressed }) => [styles.tbrItem, pressed && styles.pressed]}
                >
                  <BookCover url={b.book.coverUrl} title={b.book.title} format={b.format} width={96} />
                  <Text style={[styles.tbrTitle, { color: t.text }]} numberOfLines={1}>
                    {b.book.title}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => router.push('/(modals)/add-book?status=tbr' as Href)}
                accessibilityRole="button"
                accessibilityLabel="Add a book to your list"
                style={({ pressed }) => [styles.addTile, { borderColor: t.border }, pressed && styles.pressed]}
              >
                <Ionicons name="add" size={26} color={t.accentText} />
                <Text style={[styles.addTileText, { color: t.textSec }]}>Add a book</Text>
              </Pressable>
            </Carousel>
          </View>
        </View>

        {/* 7 — Recent sessions */}
        {recentSessions.length > 0 ? (
          <View>
            <View style={styles.section}>
              <SectionHeader
                title="Recent sessions"
                actionLabel="See all"
                onAction={() => router.push('/session/history' as Href)}
              />
              <View style={styles.sessionList}>
                {recentSessions.map((s) => (
                  <SessionRow key={s.id} session={s} book={bookByUserBookId.get(s.userBookId)} />
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {/* 8 — Challenges (hidden when there's nothing to chase) */}
        {challenges.length > 0 ? (
          <View>
            <View style={styles.section}>
              <SectionHeader title="Challenges" />
              <Carousel>
                {challenges.map((c, i) => (
                  <ChallengeCard key={i} {...c} />
                ))}
              </Carousel>
            </View>
          </View>
        ) : null}
      </ScrollView>
      </Animated.View>
      <RefreshingOverlay refreshing={refreshing} top={insets.top + 8} />
    </ScreenBackground>
  );
}

// Module-level so cards don't remount (and reload covers) on focus refetches.

// One lifetime total in the reading card's bottom row: figure over label, both
// mono, a hairline between neighbours.
function Total({ value, label, t, divider }: { value: string; label: string; t: ReturnType<typeof useTheme>; divider?: boolean }) {
  return (
    <View style={[styles.total, divider && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: t.textTer }]}>
      <Text style={[styles.totalValue, { color: t.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[styles.totalLabel, { color: t.textSec }]}>{label}</Text>
    </View>
  );
}

// Edge-to-edge horizontal scroller that aligns its first item with the page
// gutter while letting cards bleed off the right edge.
function Carousel({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.carousel}
      contentContainerStyle={styles.carouselContent}
    >
      {children}
    </ScrollView>
  );
}

function StartButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <PressBlock
      onPress={onPress}
      accessibilityLabel="Start a reading session"
      emphasis="primary"
      radius={RADIUS.lg}
      containerStyle={styles.startBtnSpacing}
      style={[styles.startBtn, { backgroundColor: t.accent, borderColor: t.border }]}
    >
      <Ionicons name="play" size={20} color={t.onAccent} />
      <Text style={[styles.startBtnText, { color: t.onAccent }]}>START READING</Text>
    </PressBlock>
  );
}

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h >= 22 || h < 5) return 'Reading late?';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

// Layout-shaped loading placeholder — reserves the real screen's structure so
// there's no jump when data arrives (skill: progressive-loading / content-jumping).
function HomeSkeleton({ topInset }: { topInset: number }) {
  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: topInset, paddingBottom: 40 }]}
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
    >
      <View style={styles.header}>
        <Skeleton width={46} height={46} radius={14} />
        <View style={styles.skelHeaderText}>
          <Skeleton width={90} height={12} />
          <Skeleton width={150} height={22} />
        </View>
        <Skeleton width={42} height={42} radius={14} />
      </View>
      <Skeleton width="100%" height={150} radius={RADIUS.card} />
      <Skeleton width="100%" height={196} radius={RADIUS.card} />
      <Skeleton width="100%" height={150} radius={RADIUS.card} />
      <Skeleton width={150} height={24} />
      <View style={styles.skelRow}>
        <Skeleton width={0} height={96} radius={RADIUS.md} style={styles.skelTile} />
        <Skeleton width={0} height={96} radius={RADIUS.md} style={styles.skelTile} />
        <Skeleton width={0} height={96} radius={RADIUS.md} style={styles.skelTile} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 18 },
  skelHeaderText: { flex: 1, gap: 6 },
  skelRow: { flexDirection: 'row', gap: 10 },
  skelTile: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontFamily: FONTS.uiBold, fontSize: 19 },
  headerText: { flex: 1, gap: 1 },
  // One tracking (1.2) for every small-caps label on Home; it was 1.6 here, 1 on cards.
  greeting: { fontFamily: FONTS.uiSemiBold, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
  name: { fontFamily: FONTS.serif, fontSize: 33, lineHeight: 37 },
  iconBtn: { width: 42, height: 42, borderRadius: RADIUS.md, borderWidth: BORDER_WIDTH, alignItems: 'center', justifyContent: 'center' },

  // Your reading: level row + a row of lifetime totals
  readingCard: { gap: 14 },
  totals: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  total: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 4 },
  totalValue: { fontFamily: FONTS.monoBold, fontSize: 18, lineHeight: 22, fontVariant: ['tabular-nums'], includeFontPadding: false },
  totalLabel: { fontFamily: FONTS.mono, fontSize: 10, letterSpacing: 0.8 },

  levelCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  xpWrap: { flex: 1, gap: 5 },
  xpText: { fontFamily: FONTS.mono, fontSize: 12, fontVariant: ['tabular-nums'] },

  kicker: { fontFamily: FONTS.uiBold, fontSize: 11, letterSpacing: 1.2, marginBottom: 12 },
  bookRow: { flexDirection: 'row', gap: 14 },
  kickerTight: { marginBottom: 0 },
  bookChev: { alignSelf: 'center' },
  bookInfo: { flex: 1, gap: 3, justifyContent: 'center' },
  bookTitle: { fontFamily: FONTS.uiSemiBold, fontSize: 17, lineHeight: 22 },
  bookAuthor: { fontFamily: FONTS.uiRegular, fontSize: 13 },
  bookProgress: { gap: 5, marginTop: 8 },
  pageText: { fontFamily: FONTS.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  // Primary CTAs match PrimaryButton: 52 tall, thick ink border, lg radius.
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH_THICK,
  },
  startBtnSpacing: { marginTop: 16 },
  startBtnText: { fontFamily: FONTS.uiBold, fontSize: 15, letterSpacing: 1, ...NO_FONT_PAD },
  emptyCover: { width: 52, height: 78, borderRadius: RADIUS.sm, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: FONTS.serifBold, fontSize: 18, lineHeight: 22, marginTop: 2 },
  emptyText: { fontFamily: FONTS.uiRegular, fontSize: 13, lineHeight: 18, marginTop: 2 },

  // Extra air above titled sections (18 + 10) so cards and sections stop running
  // together at one even gap; cards keep the plain 18.
  section: { gap: 14, marginTop: 10 },
  sessionList: { gap: 8 },
  carousel: { marginHorizontal: -18 },
  // A horizontal ScrollView clips vertical overflow, and these cards carry
  // SHADOW.card — a 4px offset that sits OUTSIDE their layout box — plus a pressed
  // state that translates 2px further down. Without reserving that here the bottom
  // of every card's shadow is sheared off. Same failure as the clipped POST REVIEW
  // button: hard shadows have to be paid for in the scroller's padding.
  carouselContent: { paddingHorizontal: 18, paddingBottom: 8, gap: 12 },
  tbrItem: { width: 96, gap: 6 },
  pressed: { opacity: 0.8 },
  tbrTitle: { fontFamily: FONTS.uiMedium, fontSize: 12 },
  addTile: {
    width: 96,
    height: 96 / 0.66,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addTileText: { fontFamily: FONTS.uiMedium, fontSize: 12 },
});
